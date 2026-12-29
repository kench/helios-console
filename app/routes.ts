import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("auth/callback", "routes/callback.tsx"),
  route("devices/:deviceId", "routes/device.tsx"),
  route(
    "devices/:deviceId/streams/:streamId/metrics",
    "routes/stream_metrics.tsx",
  ),
] satisfies RouteConfig;
