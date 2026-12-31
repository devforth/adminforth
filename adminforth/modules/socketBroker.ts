import pLimit from 'p-limit';
import { IAdminForth, IWebSocketBroker, IWebSocketClient } from "../types/Back.js";
import { AdminUser } from "../types/Common.js";
import { afLogger } from '../modules/logger.js';

const PUBLISH_FILTER_CONCURRENCY = 10;
const REAUTHORIZE_CONCURRENCY = 10;
// anonymous sockets may subscribe to /opentopic/ topics, and every subscription is kept in memory
const MAX_TOPIC_LENGTH = 512;
const MAX_TOPICS_PER_CLIENT = 1000;

export default class SocketBroker implements IWebSocketBroker {
  clients = new Map<string, IWebSocketClient>();
  // Map, not a plain object: client topic names like "toString" or "__proto__" must not hit Object.prototype
  topics = new Map<string, IWebSocketClient[]>();
  // clients of every publish that still waits for its filter, a client that leaves the topic is taken out
  private waitingPublishes = new Set<{ topic: string, clients: Set<IWebSocketClient> }>();
  adminforth: IAdminForth;
  deadCheckerRunning = false;

  constructor(adminforth: IAdminForth) {
    this.adminforth = adminforth;
  }

  async startChecker() {
    if (this.deadCheckerRunning) {
      return;
    }
    this.deadCheckerRunning = true;
    
    while (true) {
      await this.checkDeadClients();
      await this.reauthorizeClients();
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }

  async checkDeadClients() {
    const now = Date.now();
    for (const client of this.clients.values()) {
      // a browser runs the ping timer of a hidden tab only once a minute
      if (now - client.lastPing > 90_000) {
        client.close();
        this.clients.delete(client.id);
      }
    }
  }

  /**
   * Closes connections of users who lost access after the handshake (revoked session, deactivated or deleted user,
   * expired jwt), so they stop receiving topic messages. Frontend reconnects and passes handshake as anonymous.
   */
  async reauthorizeClients() {
    const limit = pLimit(REAUTHORIZE_CONCURRENCY);
    await Promise.all(
      [...this.clients.values()]
        .filter((client) => client.adminUser)
        .map((client) => limit(async () => {
          try {
            const result = await client.authorize();
            if (result.status === 'ok') {
              // keeps dbUser fresh for websocketTopicAuth and publish filters
              client.adminUser = result.adminUser;
            } else if (result.status === 'verifyFailed') {
              // server side problem, e.g. database is not available, so keep the connection and retry on next check
              afLogger.error(`Failed to verify websocket client ${client.id}: ${result.error}`);
            } else {
              client.close();
            }
          } catch (e) {
            afLogger.error(`Failed to authorize websocket client ${client.id}: ${e}`);
          }
        }))
    );
  }

  deleteClientFromTopic(client: IWebSocketClient, topic: string) {
    for (const waiting of this.waitingPublishes) {
      if (waiting.topic === topic) {
        waiting.clients.delete(client);
      }
    }
    const clients = this.topics.get(topic);
    if (!clients) {
      return;
    }
    this.topics.set(topic, clients.filter(c => c !== client));
  }

  cleanupTopicIfEmpty(topic: string) {
    if (this.topics.get(topic)?.length === 0) {
      this.topics.delete(topic);
    }
  }
  
  registerWsClient(client: IWebSocketClient): void {
    afLogger.info(`Registering new WebSocket client ${client.id}`);
    this.startChecker();

    this.clients.set(client.id, client);
    const pendingSubscriptions = new Map<string, object>();
    client.onMessage(async (message) => {
      if (this.clients.get(client.id) !== client) {
        return;
      }
      const messageText = message.toString();

      if (!messageText.trim()) {
        return;
      }

      if (messageText === 'ping') {
        client.send('pong');
        client.lastPing = Date.now();
        return;
      }

      let data: unknown;

      try {
        data = JSON.parse(messageText);
      } catch (e) {
        client.send(JSON.stringify({ type: 'error', message: 'Invalid websocket message JSON' }));
        return;
      }

      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        client.send(JSON.stringify({ type: 'error', message: 'Invalid websocket message format' }));
        return;
      }

      const payload = data as { type?: unknown; topic?: unknown };

      if (payload.type !== 'subscribe' && payload.type !== 'unsubscribe') {
        client.send(JSON.stringify({ type: 'error', message: 'Unknown websocket message type' }));
        return;
      }

      if (typeof payload.topic !== 'string' || !payload.topic) {
        client.send(JSON.stringify({ type: 'error', message: 'No topic provided' }));
        return;
      }

      const topic = payload.topic;

      if (payload.type === 'subscribe') {
        if (topic.length > MAX_TOPIC_LENGTH
          || (!client.topics.has(topic) && !pendingSubscriptions.has(topic) && client.topics.size + pendingSubscriptions.size >= MAX_TOPICS_PER_CLIENT)) {
          client.send(JSON.stringify({ type: 'error', message: 'Topic is too long or client has too many topics' }));
          return;
        }
        // Only the latest subscribe intent may commit after asynchronous authorization.
        const subscription = {};
        pendingSubscriptions.set(topic, subscription);
        let authResult = true;
        if (!topic.startsWith('/opentopic/')) {
          if (this.adminforth.config.auth.websocketTopicAuth) {
            authResult = false;
            try {
              authResult = await this.adminforth.config.auth.websocketTopicAuth(topic, client.adminUser);
            } catch (e) {
              afLogger.error(`Error in websocketTopicAuth, assuming connection not allowed ${e}`);
            }
          }
        }
        if (this.clients.get(client.id) !== client || pendingSubscriptions.get(topic) !== subscription) {
          return;
        }
        pendingSubscriptions.delete(topic);
        if (!authResult) {
          client.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
          return;
        }
        const subscribers = this.topics.get(topic) ?? [];
        if (!subscribers.includes(client)) {
          subscribers.push(client);
        }
        this.topics.set(topic, subscribers);
        client.topics.add(topic);
        if (this.adminforth.config.auth.websocketSubscribed) {
          (async () => {
            try {
              await this.adminforth.config.auth.websocketSubscribed(topic, client.adminUser);
            } catch (e) {
              afLogger.error(`Error in websocketSubscribed for topic ${topic}, ${e}`);
            }
          })(); // run in background
        }
        return;
      }

      pendingSubscriptions.delete(topic);
      this.deleteClientFromTopic(client, topic);
      this.cleanupTopicIfEmpty(topic);
      client.topics.delete(topic);
    });
    
    client.onClose(() => {
      pendingSubscriptions.clear();
      for (const topic of client.topics) {
        this.deleteClientFromTopic(client, topic);
        this.cleanupTopicIfEmpty(topic);
      }
      client.topics.clear();
      this.clients.delete(client.id);
    });

    // send ready message
    client.send(JSON.stringify({ type: 'ready' }));

  }

  /**
   * @param data the message, or a function which builds it for each receiving user, a null result skips the user
   * @param filterUsers returns true for the users who get the message, its argument is null for a client that is not signed in
   */
  async publish(topic: string, data: any, filterUsers?: (adminUser: AdminUser) => Promise<boolean>): Promise<number> {
    // checkDeadClients drops a dead client from `clients` at once, but from topics only after its close completes
    const clients = (this.topics.get(topic) ?? []).filter((client) => this.clients.get(client.id) === client);
    if (!clients.length) {
      afLogger.trace(`No clients subscribed to topic ${topic}`);
      return 0;
    }
    const message = JSON.stringify({ type: 'message', topic, data });

    if (!filterUsers && typeof data !== 'function') {
      for (const client of clients) {
        afLogger.trace(`Sending data to socket ${topic} ${JSON.stringify(data)}`);
        client.send(message);
      }
      return clients.length;
    }

    let sent = 0;
    const waiting = { topic, clients: new Set(clients) };
    this.waitingPublishes.add(waiting);
    const limit = pLimit(PUBLISH_FILTER_CONCURRENCY);
    await Promise.all(
      clients.map((client) => limit(async () => {
        if (filterUsers && !(await filterUsers(client.adminUser))) {
          afLogger.trace(`Client not authorized to receive message ${topic} ${client.adminUser}`);
          return;
        }
        let clientMessage = message;
        if (typeof data === 'function') {
          const clientData = await data(client.adminUser);
          if (clientData == null) {
            return;
          }
          clientMessage = JSON.stringify({ type: 'message', topic, data: clientData });
        }
        // it may be subscribed again and have loaded newer data since then
        if (!waiting.clients.has(client)) {
          return;
        }
        afLogger.trace(`Sending data to socket ${topic} ${clientMessage}`);
        client.send(clientMessage);
        sent++;
      }).catch((e) => {
        afLogger.error(`Error in publish to websocket topic ${topic}, client ${client.id} is skipped: ${e}`);
      }))
    );
    this.waitingPublishes.delete(waiting);
    return sent;
  }
 
}
