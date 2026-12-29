import { jest } from '@jest/globals';
import { afLogger } from '../../connectors/adminforth-connector-mysql/node_modules/adminforth/dist/index.js';
import MysqlConnector from '../../connectors/adminforth-connector-mysql/index.js';

describe('MysqlConnector allowPublicKeyRetrieval', () => {
  const poolFor = async (hostAndQuery: string) => {
    const connector: any = new MysqlConnector();
    await connector.setupClient(`mysql://us%40er:p%40ss@${hostAndQuery}`);
    return connector.client.pool;
  };
  const optionFor = async (hostAndQuery: string) => (await poolFor(hostAndQuery)).config.connectionConfig.allowPublicKeyRetrieval;

  it.each(['localhost/x', '127.0.0.1:3307/x', '[::1]:3306/x?connectionLimit=3'])('is set for %s', async (url) => {
    expect(await optionFor(url)).toBe(true);
  });

  it.each(['db/x', '10.0.0.5/x', 'db.example.com:3306/x', '[fd00::1]/x', 'localhost.example.com/x', '127.0.0.1.example.com/x'])('is not set for %s', async (url) => {
    expect(await optionFor(url)).toBe(false);
  });

  it('keeps the value from the URL', async () => {
    expect(await optionFor('localhost/x?allowPublicKeyRetrieval=false')).toBe(false);
    expect(await optionFor('db.example.com/x?allowPublicKeyRetrieval=true')).toBe(true);
  });

  it.each([
    ['caching_sha2_password', 'db.example.com/x', 1],
    ['caching_sha2_password', 'db.example.com/x?ssl=%7B%7D', 0],
    ['caching_sha2_password', 'db/x', 1],
    ['caching_sha2_password', 'localhost/x', 0],
    ['mysql_native_password', 'db.example.com/x', 0],
  ])('a server with %s on %s gives %i warnings', async (authPluginName, url, count) => {
    const warn = jest.spyOn(afLogger, 'warn').mockImplementation(() => undefined);
    const pool = await poolFor(url);
    const connection = { config: pool.config.connectionConfig, _handshakePacket: { authPluginName } };
    pool.emit('connection', connection);
    pool.emit('connection', connection);
    expect(warn).toHaveBeenCalledTimes(count);
    warn.mockRestore();
  });
});
