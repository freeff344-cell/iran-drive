// Shared room logic lives in src/lib so it can also run on the hotspot host
// device. API routes keep importing this server-facing compatibility module.
export * from "@/lib/roomCore";
