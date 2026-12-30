/// <reference lib="webworker" />
// Proceso en segundo plano: lee el archivo del modelo por bloques y atiende a la interfaz.
import wasmUrl from "wa-sqlite/dist/wa-sqlite.wasm?url";

import type { Db } from "./db";
import type { ExportResult, Request, Response } from "./protocol";
import { Session } from "./session";
import { openDatabase } from "./sqlite";

declare const self: DedicatedWorkerGlobalScope;

let db: Db | null = null;
let session: Session | null = null;

const send = (message: Response) => self.postMessage(message);
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function closeAll() {
  session = null;
  if (db) {
    const current = db;
    db = null;
    try {
      await current.close();
    } catch {
      // la base ya estaba cerrada
    }
  }
}

async function open(file: File) {
  await closeAll();
  const reader = new FileReaderSync();
  send({ type: "progress", message: "Abriendo la base en modo de solo lectura…", fraction: 0.01 });
  db = await openDatabase(
    {
      size: file.size,
      read: (offset, length) =>
        new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + length))),
    },
    { wasmUrl },
  );
  let last = 0;
  session = await Session.load(db, file.name, file.size, (message, fraction) => {
    const now = Date.now();
    if (now - last > 60 || fraction >= 1) {
      last = now;
      send({ type: "progress", message, fraction });
    }
  });
  send({ type: "loaded", view: session.view() });
}

function need(): Session {
  if (!session) throw new Error("No hay ningún modelo montado.");
  return session;
}

let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  queue = queue.then(async () => {
    try {
      if (request.type === "open") {
        await open(request.file);
      } else if (request.type === "close") {
        await closeAll();
      } else if (request.type === "export") {
        const file = need().export(request.target, request.file);
        const result: ExportResult = {
          blob: new Blob([file.data as BlobPart], { type: file.mime }),
          fileName: file.fileName,
        };
        send({ type: "reply", id: request.id, ok: true, result });
      } else if (request.type === "valveBases") {
        send({
          type: "reply",
          id: request.id,
          ok: true,
          result: need().setValveBases(request.bases),
        });
      } else if (request.type === "curveDetail") {
        send({
          type: "reply",
          id: request.id,
          ok: true,
          result: need().curveDetail(request.curveId),
        });
      } else if (request.type === "patternDetail") {
        send({
          type: "reply",
          id: request.id,
          ok: true,
          result: need().patternDetail(request.patternId),
        });
      }
    } catch (error) {
      if (request.type === "open") {
        await closeAll();
        send({ type: "failed", message: errorText(error) });
      } else if ("id" in request) {
        send({ type: "reply", id: request.id, ok: false, error: errorText(error) });
      }
    }
  });
};
