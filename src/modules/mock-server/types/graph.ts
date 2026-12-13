/**
 * The endpoint graph, the values inside it, and what executing one produces.
 *
 * Declared whole here even though M1 implements only two node kinds and one
 * value kind. The unions are the contract the studio, the validator and the
 * executor all read, and widening a union later is additive; discovering
 * halfway through M3 that `NodeKind` was never a union is not.
 *
 * See `docs/mock-server-studio.md` §5 and §6.
 */

/** Methods a mock endpoint can answer. Mirrors the Prisma `HttpMethod` enum. */
/**
 * `QUERY` is the newest of these and the odd one out in every layer below.
 *
 * RFC 10008 (Proposed Standard, 2026) defines it as a **safe, idempotent,
 * cacheable** method that *requires* a request body — a GET that can carry a
 * query too large or too structured for a URL. It is exactly the method a mock
 * server should know about early, because the people adopting it first are the
 * ones with nothing to test against.
 *
 * It is also the one method Next.js route handlers cannot export: they support
 * `GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS` and answer 405 to anything
 * else, before any code here runs. See `src/proxy.ts`, which is where a QUERY
 * request is actually served from and why.
 */
export const HTTP_METHODS = [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
    "QUERY",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

/** The seven a Next.js `route.ts` may export. `QUERY` is served by the proxy. */
export const ROUTE_HANDLER_METHODS: readonly HttpMethod[] = [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
];

/**
 * Every node the canvas will ever place. Only `request` and `response` execute
 * today; the rest are rejected by `validateGraph` with a reason naming the
 * milestone, rather than silently doing nothing at runtime.
 */
export const NODE_KINDS = [
    "request",
    "auth",
    "validate",
    "condition",
    "switch",
    "delay",
    "randomBranch",
    "setVariable",
    "transform",
    "log",
    "httpRequest",
    "response",
] as const;

export type NodeKind = (typeof NODE_KINDS)[number];

/**
 * The kinds whose `data` has a declared shape rather than a bag of JSON.
 *
 * **This is about the type, not about execution**, and the distinction cost a
 * real bug. It used to be called `IMPLEMENTED_NODE_KINDS` and described as "the
 * kinds `executeGraph` can actually run", which was true in M1 when those were
 * the same two. M4 through M8 then added eight running node kinds and updated
 * the registry's `implemented` flag — the *other* answer to the same question —
 * without touching this. `validateGraph` was reading this one, so from M4 on
 * every graph containing a condition, a delay, a branch or an auth node was
 * refused on save as `unsupported_node`.
 *
 * Whether a kind *runs* is `nodeDefinition(kind).implemented`, in the registry,
 * which is where the executor and the palette both read it. There is one answer
 * to that question and this is not it.
 */
export const TYPED_NODE_KINDS = ["request", "response"] as const satisfies readonly NodeKind[];

export type TypedNodeKind = (typeof TYPED_NODE_KINDS)[number];

/** Anything JSON can hold. The hub value every codec and node passes around. */
export type JsonValue =
    string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * Where a value in a response comes from.
 *
 * Declared in full; `resolveValue` implements `static` and reports every other
 * kind as unsupported until M2 builds the picker that produces them. The
 * recursion in `object` and `array` is what makes arbitrary nesting free once
 * the tree editor exists.
 */
export type ValueExpr =
    | { readonly kind: "static"; readonly value: JsonValue }
    | { readonly kind: "request"; readonly source: RequestSource; readonly path: string }
    | { readonly kind: "env"; readonly key: string }
    | { readonly kind: "var"; readonly name: string }
    | { readonly kind: "faker"; readonly fn: string; readonly args?: JsonValue }
    | { readonly kind: "uuid" }
    | { readonly kind: "now"; readonly format: "iso" | "epochMs" | "epochSeconds" }
    | { readonly kind: "template"; readonly parts: readonly (string | ValueExpr)[] }
    | { readonly kind: "object"; readonly fields: readonly ObjectField[] }
    | { readonly kind: "array"; readonly of: ValueExpr; readonly count: CountExpr }
    | { readonly kind: "oneOf"; readonly options: readonly ValueExpr[] };

/** The tags of `ValueExpr`, as a runtime list so a stored value can be checked. */
export const VALUE_KINDS = [
    "static",
    "request",
    "env",
    "var",
    "faker",
    "uuid",
    "now",
    "template",
    "object",
    "array",
    "oneOf",
] as const;

export type ValueKind = (typeof VALUE_KINDS)[number];

/**
 * The kinds `resolveValue` can produce a result for.
 *
 * All of them, as of M2. `faker` is listed because the expression is
 * resolvable — whether a given *context* can resolve it depends on the injected
 * provider, which is a runtime question and not a shape one.
 */
export const IMPLEMENTED_VALUE_KINDS = VALUE_KINDS;

export const REQUEST_SOURCES = ["body", "header", "cookie", "query", "param"] as const;

export type RequestSource = (typeof REQUEST_SOURCES)[number];

export type ObjectField = {
    readonly key: string;
    readonly value: ValueExpr;
};

export type CountExpr =
    | { readonly kind: "fixed"; readonly n: number }
    | { readonly kind: "range"; readonly min: number; readonly max: number };

export type HeaderRow = {
    readonly name: string;
    readonly value: string;
};

/**
 * One field a document said a request carries, and whether it may be omitted.
 *
 * `name` is a header name, a query key or a JSON path into the body, depending
 * on which list it sits in.
 */
export type DeclaredField = {
    readonly name: string;
    readonly required: boolean;
};

/**
 * What a specification said a request to this route looks like.
 *
 * Written by the OpenAPI importer onto the entry node and read by the path
 * pickers, which is the whole reason it exists: until this was here, the only
 * thing that could tell the reader a route takes a `channelId` header was
 * traffic — so a freshly imported route offered nothing until somebody had
 * already called it blind. A document knows the answer before the first request.
 *
 * It is a **claim, not a measurement**, and the picker labels it as one. The
 * document may be out of date and the mock does not enforce it; enforcement is
 * what a `validate` node does, and that is a separate node the author can see
 * and delete.
 */
export type DeclaredRequestShape = {
    readonly headers: readonly DeclaredField[];
    readonly query: readonly DeclaredField[];
    /** An example body, whose keys become body paths. `null` for no body. */
    readonly body: JsonValue;
};

/**
 * The entry anchor. Nothing to configure — it is where execution starts.
 *
 * `declared` is not configuration: it is what an import read off the document,
 * carried on the one node that is always present, so a route's contract travels
 * with its graph rather than in a column nothing else would use.
 */
export type RequestNodeData = {
    readonly declared?: DeclaredRequestShape;
};

export type ResponseNodeData = {
    readonly status: number;
    readonly contentType: string;
    readonly headers: readonly HeaderRow[];
    readonly body: ValueExpr;
};

export type GraphNode =
    | {
          readonly id: string;
          readonly kind: "request";
          readonly position: NodePosition;
          readonly data: RequestNodeData;
      }
    | {
          readonly id: string;
          readonly kind: "response";
          readonly position: NodePosition;
          readonly data: ResponseNodeData;
      }
    | {
          readonly id: string;
          readonly kind: Exclude<NodeKind, TypedNodeKind>;
          readonly position: NodePosition;
          readonly data: Record<string, JsonValue>;
      };

export type NodePosition = {
    readonly x: number;
    readonly y: number;
};

export type GraphEdge = {
    readonly id: string;
    readonly source: string;
    /** `"next"`, `"true"`, `"false"`, `` `case:${string}` `` … */
    readonly sourceHandle: string;
    readonly target: string;
};

/**
 * What lives in `Endpoint.graph`.
 *
 * `schemaVersion` is the whole reason a graph saved today keeps executing after
 * the node set moves on: `migrateGraph` walks a document forward on read, and
 * the next save writes the new shape back.
 */
export type GraphDocument = {
    readonly schemaVersion: 1;
    readonly nodes: readonly GraphNode[];
    readonly edges: readonly GraphEdge[];
    readonly viewport?: NodePosition & { readonly zoom: number };
};

export const GRAPH_SCHEMA_VERSION = 1;

/** How a graph can be unusable. Reported at save, never discovered at runtime. */
export const GRAPH_PROBLEM_REASONS = [
    "not_a_document",
    "unknown_schema_version",
    "no_request_node",
    "many_request_nodes",
    "no_response_node",
    "unreachable_node",
    "path_without_response",
    "cycle",
    "unknown_handle",
    "unsupported_node",
    "unsupported_value",
    "unsupported_content_type",
    "invalid_status",
    "value_too_deep",
] as const;

export type GraphProblemReason = (typeof GRAPH_PROBLEM_REASONS)[number];

export type GraphProblem = {
    readonly reason: GraphProblemReason;
    /** Which node raised it, when one can be pinpointed. */
    readonly nodeId?: string;
};

export type GraphValidation =
    | { readonly ok: true; readonly graph: GraphDocument }
    | { readonly ok: false; readonly problems: readonly GraphProblem[] };

/** The request, normalised, as every node reads it. */
export type NormalizedRequest = {
    readonly method: HttpMethod;
    /** Normalised path, no query string, no trailing slash. */
    readonly path: string;
    /** Extracted from `:name` segments and the `*` tail. */
    readonly params: Readonly<Record<string, string>>;
    readonly query: Readonly<Record<string, string>>;
    /** Lower-cased names, as HTTP defines them. */
    readonly headers: Readonly<Record<string, string>>;
    readonly cookies: Readonly<Record<string, string>>;
    /** Parsed when the content type says JSON, otherwise the raw text. */
    readonly body: JsonValue;
};

export type MockResponse = {
    readonly status: number;
    readonly headers: readonly HeaderRow[];
    readonly body: string;
};

export const EXECUTION_ERROR_REASONS = [
    "graph_invalid",
    "no_entry_node",
    "no_response_on_path",
    "step_budget_exceeded",
    "deadline_exceeded",
    "value_depth_exceeded",
    "response_too_large",
    "unsupported_node",
    "unsupported_value",
] as const;

export type ExecutionErrorReason = (typeof EXECUTION_ERROR_REASONS)[number];

/** One line of the trace panel: which node ran, and for how long. */
export type TraceEntry = {
    readonly nodeId: string;
    readonly kind: NodeKind;
    readonly ms: number;
};

/** What a `log` node produced, collected rather than written to stdout. */
export type ExecutionLogLine = {
    readonly level: "debug" | "info" | "warn";
    readonly message: string;
};

export type ExecutionResult =
    | {
          readonly ok: true;
          readonly response: MockResponse;
          readonly trace: readonly TraceEntry[];
          readonly log: readonly ExecutionLogLine[];
      }
    | {
          readonly ok: false;
          readonly reason: ExecutionErrorReason;
          readonly nodeId?: string;
          readonly trace: readonly TraceEntry[];
          readonly log: readonly ExecutionLogLine[];
      };

/**
 * Everything a node may read or touch, all of it injected.
 *
 * `clock` and `random` are parameters rather than globals so the whole executor
 * is testable without a fake timer, and so the reproducibility invariant in
 * §6.2 — same graph, same request, same seed, identical bytes — is something a
 * test can actually assert.
 */
/** Runs a pattern test under a time limit; a test that runs out of time is `false`. */
export type RegexGuard = (test: () => boolean) => boolean;

export type ExecutionContext = {
    readonly request: NormalizedRequest;
    readonly env: Readonly<Record<string, string>>;
    /**
     * Monotonic, for the deadline. Not a wall clock: `performance.now()` on the
     * server, a counter in a test, and neither is a date anybody can render.
     */
    readonly clock: () => number;
    /** Epoch milliseconds — what a `now` value expression renders. */
    readonly now: () => number;
    /** Seeded. See `domain/seeded-random.ts` for why it is never `Math.random`. */
    readonly random: () => number;
    /**
     * Fake data, injected rather than imported.
     *
     * `@faker-js/faker` is roughly three megabytes and `domain/` is reachable
     * from the client bundle, so a static import here would ship it to every
     * visitor of every tool on the site. The provider is wired in by a
     * server-only module, and a context without one simply cannot resolve
     * `faker` values — which is exactly what a preview running somewhere
     * without it should do.
     */
    readonly faker?: (id: string, random: () => number) => JsonValue;
    /**
     * The kill timer around a `matches` condition, whose pattern is the owner's
     * and whose text is any stranger's. Injected because `domain/` reaches the
     * client bundle and the timer is Node's; the server always wires one in.
     */
    readonly regexGuard?: RegexGuard;
    /**
     * How a `delay` node waits. Injected so a test resolves instantly and the
     * executor never reaches for a global timer.
     */
    readonly sleep: (ms: number) => Promise<void>;
    /**
     * How an `httpRequest` node reaches the network — absent unless the caller
     * wired one in, which is what keeps the whole SSRF surface unreachable by
     * default. The guard stack lives behind it in
     * `repository/outbound.ts`; `domain/` never opens a socket.
     */
    readonly outbound?: (input: {
        url: string;
        method: string;
        headers: Record<string, string>;
        body: string | null;
    }) => Promise<
        | { ok: true; status: number; headers: Record<string, string>; body: JsonValue }
        | { ok: false; reason: string }
    >;
    readonly deadlineAt: number;
    vars: Record<string, JsonValue>;
};

export type NodeResult =
    | { readonly kind: "continue"; readonly handle: string }
    | { readonly kind: "respond"; readonly response: MockResponse }
    | { readonly kind: "error"; readonly reason: ExecutionErrorReason };
