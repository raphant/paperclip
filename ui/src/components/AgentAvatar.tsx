import { agentAvatarUrl } from "@/lib/agent-avatar-url";
import { useContext, useState } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { agentsApi } from "@/api/agents";
import { useOptionalCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { resolveAgentAppearance, type AgentAppearance, type AgentAvatarSize, type CharacterState } from "@paperclipai/shared";
import { cn } from "@/lib/utils";
import { agentIconMaskUrl, ObjectIcon } from "@/lib/agent-icons";
import { deriveInitials } from "./Identity";

export type AvatarAgent = { id?: string; name?: string; appearance?: AgentAppearance | null; avatarUrl?: string | null; icon?: string | null };
export const avatarSizeClasses: Record<AgentAvatarSize, string> = {
  16: "size-4", 20: "size-5", 24: "size-6", 32: "size-8", 40: "size-10", 48: "size-12",
  64: "size-16", 96: "size-24", 128: "size-32", 256: "size-64", 512: "size-128",
};
export interface AgentAvatarProps {
  agent?: AvatarAgent | null;
  appearance?: AgentAppearance | null;
  size?: AgentAvatarSize;
  name?: string;
  label?: string;
  pose?: CharacterState;
  muted?: boolean;
  className?: string;
  /**
   * The agent's `icon`. When it is one of the 16 role icons, the avatar draws that icon instead of the face, in the
   * agent's palette color made lighter on dark and darker on light, or grey when muted. Any other value, or none,
   * keeps the face. Callers rarely pass it: by default the avatar takes `agent.icon`, and when the `agent` object has
   * no `icon` value (a run, a cost row, a mention), it looks the agent up by id in the selected company's
   * agents list (`useAgentIcon`).
   */
  icon?: string | null;
}

let detachedClient: QueryClient | null = null;

/**
 * The icon to draw for an avatar: the `icon` prop if given, else `agent.icon`, else, when the `agent` object has no
 * `icon` value, the icon of the agent with that id in the selected company's agents list. The list read uses the
 * page's cached `queryKeys.agents.list` and fetches only when nothing is cached. Used by AgentAvatar and
 * AgentCharacter, so every avatar of one agent draws the same picture.
 */
export function useAgentIcon(agent: AvatarAgent | null | undefined, icon: string | null | undefined): string | null | undefined {
  const contextClient = useContext(QueryClientContext);
  const companyId = useOptionalCompany()?.selectedCompanyId ?? null;
  const known = icon !== undefined ? icon : agent?.icon;
  const lookup = known === undefined && !!agent?.id && !!companyId && contextClient != null;
  const { data: agents } = useQuery(
    {
      queryKey: queryKeys.agents.list(companyId ?? ""),
      queryFn: () => agentsApi.list(companyId!),
      enabled: lookup,
      staleTime: Infinity,
    },
    contextClient ?? (detachedClient ??= new QueryClient()),
  );
  if (!lookup) return known;
  return agents?.find(a => a.id === agent!.id)?.icon ?? null;
}

export function AgentAvatar({ agent, appearance, size = 24, name, label, pose = "rest", muted = false, className, icon: iconProp }: AgentAvatarProps) {
  const identity = resolveAgentAppearance(appearance ?? agent?.appearance, agent?.id);
  const icon = useAgentIcon(agent, iconProp);
  const src = agentAvatarUrl(identity, size, 1, pose, muted);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (agentIconMaskUrl(icon)) {
    return (
      // The picked sheet's color rule: the agent's color made lighter on dark and darker on light, so pale colors stay readable.
      <span data-slot="agent-avatar" data-agent-role-icon={icon}
        className={cn("relative inline-flex shrink-0 items-center justify-center align-middle", avatarSizeClasses[size],
          muted ? "text-muted-foreground" : "text-[color-mix(in_srgb,var(--agent-icon-c)_50%,#000)] dark:text-[color-mix(in_srgb,var(--agent-icon-c)_72%,#fff)]", className)}
        style={{ ["--agent-icon-c" as string]: `var(--agent-cap-v1-${identity.paletteId}-b)` }}
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <ObjectIcon name={icon!} className="size-[72%]" />
      </span>
    );
  }
  return (
    <span data-slot="agent-avatar" className={cn("relative inline-flex shrink-0 items-center justify-center align-middle", avatarSizeClasses[size], className)}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {failedUrl === src ? <span className="text-xs text-muted-foreground">{deriveInitials(name ?? agent?.name ?? "Agent")}</span> :
        <img src={src} srcSet={`${agentAvatarUrl(identity, size, 2, pose, muted)} 2x`} alt="" width={size} height={size}
          decoding="async" loading="lazy" className="size-full object-contain" onError={() => setFailedUrl(src)} />}
    </span>
  );
}
