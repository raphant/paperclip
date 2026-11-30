import type { AdapterEnvironmentCheck, ServerAdapterModule } from "@paperclipai/adapter-utils";

export function getAdapterEnvironmentRejection(
  adapter: Pick<ServerAdapterModule, "localOnly"> | null | undefined,
  driver: string,
): AdapterEnvironmentCheck | null {
  if (driver === "local" || !adapter?.localOnly) return null;
  return { ...adapter.localOnly, level: "error" };
}
