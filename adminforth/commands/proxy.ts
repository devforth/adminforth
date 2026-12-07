// tsproxy.ts
import { writeFile, unlink } from 'fs/promises';
import { randomUUID } from 'crypto';
import { pathToFileURL } from 'url';
import path from 'path';

(async () => {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }

  const code = Buffer.concat(chunks).toString();

  const tmpFileName = `.tmp-tsproxy-${randomUUID()}.ts`;
  
  const tmpFile = path.join(process.cwd(), tmpFileName);

  let capturedLogs: any[] = [];
  console.log = (...args: any[]) => {
    capturedLogs.push(args);
  }

  process.env.HEAVY_DEBUG && console.log(`🪲 TMP proxy file: ${tmpFile}`);
  process.env.HEAVY_DEBUG && console.log(`🪲 Current working directory: ${process.cwd()}`);
  
  let output: string;
  try {
    // Save code to a temp file
    await writeFile(tmpFile, code);

    // Dynamically import the file
    const module = await import(pathToFileURL(tmpFile).href);

    if (typeof module.exec !== 'function') {
      throw new Error("Module does not export an 'exec' function");
    }

    const result = await Promise.resolve(module.exec());

    output = JSON.stringify({
      result,
      capturedLogs,
      error: null
    });
  } catch (error: any) {
    output = JSON.stringify({
      error: error.message,
      stack: error.stack,
      capturedLogs
    });
  } finally {
    await unlink(tmpFile).catch(() => {});
  }

  // exit as soon as the result is flushed: a handle left open by the app (a logger worker, a db pool, a timer)
  // must not keep this process, and the CLI waiting for it, alive forever
  process.stdout.write(`>>>>>>>${output}<<<<<<<\n`, () => process.exit());
})();
