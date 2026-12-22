import { isContextOverflow } from "@earendil-works/pi-ai/compat";
import assert from "node:assert/strict";
import * as http from "node:http";
import test from "node:test";
import { AnthropicCapture, describeFailure, MAX_REQUEST_BODY_BYTES, TurnRelay } from "../src/turn-relay.ts";

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("missing address");
      resolve(address.port);
    });
  });
}

test("relays one upstream Messages request and captures its SSE response", async () => {
  const upstreamBodies: string[] = [];
  const upstreamBetas: string[] = [];
  const upstream = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    upstreamBodies.push(body);
    upstreamBetas.push(String(request.headers["anthropic-beta"] ?? ""));
    response.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_test" });
    const usage = {
      input_tokens: 2,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    };
    const events = [
      { type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hello" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
      { type: "message_stop" },
    ];
    response.end(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  });
  const upstreamPort = await listen(upstream);
  const observed: string[] = [];
  const relay = new TurnRelay(
    `http://127.0.0.1:${upstreamPort}`,
    5_000,
    (event) => observed.push(event.type),
    (body) => Buffer.from(JSON.stringify({ ...JSON.parse(body.toString("utf8")), rewritten: true })),
    ["native-tools-test"],
  );

  try {
    const baseUrl = await relay.start();
    const first = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "anthropic-beta": "existing-test" },
      body: "{}",
    });
    assert.equal(first.status, 200);
    await first.text();
    const second = await fetch(`${baseUrl}/v1/messages`, { method: "POST", body: "{}" });
    assert.equal(second.status, 400);
    await relay.settled();

    assert.equal(upstreamBodies.length, 1);
    assert.deepEqual(JSON.parse(upstreamBodies[0]!), { rewritten: true });
    assert.deepEqual(JSON.parse(relay.originalRequestBody!.toString("utf8")), {});
    assert.equal(upstreamBetas[0], "existing-test,native-tools-test");
    assert.equal(relay.used, true);
    assert.equal(relay.denied, 1);
    assert.equal(relay.capture.complete, true);
    assert.equal(relay.capture.message?.content[0]?.type, "text");
    assert.equal((relay.capture.message?.content[0] as { text: string }).text, "hello");
    assert.equal(relay.requestId, "req_test");
    assert.deepEqual(observed.at(-1), "message_stop");

    relay.finishTurn();
    assert.equal(relay.originalRequestBody, undefined);
    assert.equal(relay.requestBody, undefined);
    const nextObserved: string[] = [];
    relay.beginTurn((event) => nextObserved.push(event.type));
    const next = await fetch(`${baseUrl}/v1/messages`, { method: "POST", body: '{"turn":2}' });
    assert.equal(next.status, 200);
    await next.text();
    await relay.settled();
    assert.equal(upstreamBodies.length, 2);
    assert.deepEqual(JSON.parse(upstreamBodies[1]!), { turn: 2 });
    assert.equal(relay.denied, 0);
    assert.equal(relay.capture.complete, true);
    assert.equal(nextObserved.at(-1), "message_stop");
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("forwards a 40 MB body, as a conversation with many images makes", async () => {
  let received = 0;
  const upstream = http.createServer((request, response) => {
    request.on("data", (chunk: Buffer) => (received += chunk.length));
    request.on("end", () => response.writeHead(500).end());
  });
  const relay = new TurnRelay(`http://127.0.0.1:${await listen(upstream)}`, 60_000);
  const body = Buffer.alloc(40 * 1024 * 1024, 120);
  try {
    const answer = await fetch(`${await relay.start()}/v1/messages`, { method: "POST", body });
    assert.equal(answer.status, 500);
    assert.equal(received, body.length);
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("Pi takes a too large request for an overflow, so it compacts", () => {
  const errorMessage =
    "Incomplete Claude Code upstream response (status unknown, capture incomplete, relay failure Error: " +
    `request_too_large: Claude Code request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes)`;
  assert.equal(isContextOverflow({ stopReason: "error", errorMessage } as never), true);
});

test("rejects declared and chunked bodies above Anthropic's limit without contacting upstream", async () => {
  let upstreamRequests = 0;
  const upstream = http.createServer((request, response) => {
    upstreamRequests += 1;
    response.writeHead(500).end();
  });
  const upstreamPort = await listen(upstream);
  const relay = new TurnRelay(`http://127.0.0.1:${upstreamPort}`, 5_000);
  const oversized = Buffer.alloc(MAX_REQUEST_BODY_BYTES + 1, 120);

  try {
    const baseUrl = await relay.start();
    const target = new URL(`${baseUrl}/v1/messages`);
    const chunkedStatus = await new Promise<number>((resolve, reject) => {
      let settled = false;
      const request = http.request(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname,
          method: "POST",
          headers: { "transfer-encoding": "chunked" },
        },
        (response) => {
          settled = true;
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      request.on("error", (error) => {
        if (!settled) reject(error);
      });
      request.end(oversized);
    });
    assert.equal(chunkedStatus, 413);
    await relay.settled();
    assert.equal(upstreamRequests, 0);
    assert.match(relay.failure ?? "", /request_too_large: .*exceeds 134217728 bytes/);

    relay.finishTurn();
    relay.beginTurn();
    const declared = await fetch(target, { method: "POST", body: oversized });
    assert.equal(declared.status, 413);
    const payload = (await declared.json()) as { error?: { message?: string } };
    assert.match(payload.error?.message ?? "", /request_too_large: .*exceeds 134217728 bytes/);
    await relay.settled();
    assert.equal(upstreamRequests, 0);
    assert.equal(relay.originalRequestBody, undefined);
    assert.equal(relay.requestBody, undefined);
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("releases request-body ownership at turn finish without duplicate unchanged buffers", async () => {
  let receivedBytes = 0;
  const upstream = http.createServer(async (request, response) => {
    for await (const chunk of request) receivedBytes += chunk.length;
    response.writeHead(200, { "content-type": "text/event-stream" }).end();
  });
  const upstreamPort = await listen(upstream);
  const relay = new TurnRelay(`http://127.0.0.1:${upstreamPort}`, 5_000);

  try {
    const baseUrl = await relay.start();
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      body: Buffer.alloc(2 * 1024 * 1024, 97),
    });
    assert.equal(response.status, 200);
    await response.text();
    await relay.settled();
    assert.equal(receivedBytes, 2 * 1024 * 1024);
    assert.equal(relay.originalRequestBody?.length, 2 * 1024 * 1024);
    assert.strictEqual(relay.requestBody, relay.originalRequestBody);

    relay.finishTurn();
    assert.equal(relay.originalRequestBody, undefined);
    assert.equal(relay.requestBody, undefined);
    relay.finishTurn();
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("surfaces an error event from an otherwise successful SSE stream", async () => {
  const upstream = http.createServer(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const usage = { input_tokens: 2, output_tokens: 0 };
    response.end(
      [
        `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } })}\n\n`,
        `event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })}\n\n`,
      ].join(""),
    );
  });
  const upstreamPort = await listen(upstream);
  const relay = new TurnRelay(`http://127.0.0.1:${upstreamPort}`, 5_000);

  try {
    const baseUrl = await relay.start();
    const response = await fetch(`${baseUrl}/v1/messages`, { method: "POST", body: "{}" });
    assert.equal(response.status, 200);
    await response.text();
    await relay.settled();

    assert.equal(relay.capture.complete, false);
    assert.equal(relay.errorText(), "overloaded_error: Overloaded");
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("does not complete a zero-delta tool block at message_stop", () => {
  const usage = { input_tokens: 2, output_tokens: 1 };
  const events = [
    { type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } },
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tool1", name: "demo", input: {} } },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage },
    { type: "message_stop" },
  ];
  const capture = new AnthropicCapture();
  capture.feed(new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")));
  capture.finish();
  assert.equal(capture.complete, false);
});

test("captures a normally closed tool call", () => {
  const usage = { input_tokens: 2, output_tokens: 1 };
  const events = [
    { type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } },
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tool1", name: "demo", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"query":"*"}' } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage },
    { type: "message_stop" },
  ];
  const capture = new AnthropicCapture();
  capture.feed(new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")));
  capture.finish();
  assert.equal(capture.complete, true);
  assert.equal(capture.incompleteToolCall, false);
  assert.deepEqual(capture.message?.content[0], { type: "tool_use", id: "tool1", name: "demo", input: { query: "*" } });
});

test("a late tool stop cannot complete a cut tool call", () => {
  const usage = { input_tokens: 2, output_tokens: 1 };
  const events = [
    { type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } },
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tool1", name: "demo", input: {} } },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage },
    { type: "message_stop" },
    { type: "content_block_stop", index: 0 },
    { type: "message_stop" },
  ];
  const capture = new AnthropicCapture();
  capture.feed(new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")));
  capture.finish();
  assert.equal(capture.complete, false);
  assert.equal(capture.incompleteToolCall, true);
});

test("describes relay failures with their error code and nested errors", () => {
  const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), { code: "ECONNREFUSED" });
  assert.equal(describeFailure(refused), "Error: connect ECONNREFUSED 127.0.0.1:1");
  const timeout = Object.assign(new Error("connect ETIMEDOUT 10.0.0.1:443"), { code: "ETIMEDOUT" });
  const every = Object.assign(new AggregateError([refused, timeout]), { code: "ETIMEDOUT" });
  assert.equal(
    describeFailure(every),
    "AggregateError (ETIMEDOUT) [Error: connect ECONNREFUSED 127.0.0.1:1; Error: connect ETIMEDOUT 10.0.0.1:443]",
  );
  assert.equal(describeFailure(Object.assign(new Error(""), { code: "ECONNRESET" })), "Error (ECONNRESET)");
  assert.equal(describeFailure("nope"), "UnknownError");
});

test("captures SSE errorType and reuses keep-alive upstream connections across turns", async () => {
  const capture = new AnthropicCapture();
  capture.feed(
    new TextEncoder().encode(
      `data: ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "try later" } })}\n\n`,
    ),
  );
  capture.finish();
  assert.equal(capture.errorType, "overloaded_error");
  assert.equal(capture.error, "overloaded_error: try later");

  let connections = 0;
  const upstream = http.createServer(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const usage = { input_tokens: 1, output_tokens: 1 };
    const events = [
      { type: "message_start", message: { id: "m_ka", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
      { type: "message_stop" },
    ];
    response.end(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  });
  upstream.on("connection", () => {
    connections += 1;
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const { port } = upstream.address() as { port: number };
  const relay = new TurnRelay(`http://127.0.0.1:${port}`);
  try {
    const baseUrl = await relay.start();
    for (let turn = 0; turn < 2; turn++) {
      relay.beginTurn();
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "sonnet", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] }),
      });
      await response.text();
      assert.equal(response.status, 200);
      assert.equal(relay.capture.complete, true);
      await relay.settled();
      relay.finishTurn();
    }
    assert.equal(connections, 1, "consecutive turns should reuse the pooled keep-alive socket");
  } finally {
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("TurnRelay abort settles a waiting upstream request promptly", async () => {
  const pendingResponses: http.ServerResponse[] = [];
  const upstream = http.createServer(async (request, response) => {
    for await (const _chunk of request);
    // Hold response open indefinitely until client aborts or server closes.
    pendingResponses.push(response);
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const { port } = upstream.address() as { port: number };
  const relay = new TurnRelay(`http://127.0.0.1:${port}`, 30_000);
  try {
    const baseUrl = await relay.start();
    relay.beginTurn();
    const requestPromise = fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "sonnet", messages: [{ role: "user", content: [{ type: "text", text: "wait" }] }] }),
    }).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 40));
    const startedAbort = Date.now();
    relay.abort();
    await relay.settled();
    assert.ok(Date.now() - startedAbort < 1_000, "abort should settle waiting upstream request immediately");
    await requestPromise;
  } finally {
    for (const res of pendingResponses) res.destroy();
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});
