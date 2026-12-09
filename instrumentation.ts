import type { Instrumentation } from "next";

// Keep request bodies, URLs, headers, error messages and stack traces out of
// custom logs. The route type is framework metadata, never a user identifier.
export const onRequestError: Instrumentation.onRequestError = (_error, _request, context) => {
  console.error(JSON.stringify({
    event: "budgetku.request_error",
    routeType: context.routeType,
    routerKind: context.routerKind,
  }));
};
