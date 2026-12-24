/** The room screen is four short pages instead of one long one. Which of them someone sees depends on what they may change. */
export const LOBBY_TABS = ['players', 'tank', 'match', 'rules'] as const
export type LobbyTab = (typeof LOBBY_TABS)[number]

/** The tabs offered: everyone sees who is here, a seated player their own tank, and only the host the match and its rules. */
export function lobbyTabs(host: boolean, seated: boolean): LobbyTab[] {
  return LOBBY_TABS.filter(id => id === 'players' || (id === 'tank' ? seated : host))
}

/** The tab to show: the one in use while it is still offered, else the players. */
export function keepTab(want: string, offered: readonly LobbyTab[]): LobbyTab {
  return offered.find(id => id === want) ?? 'players'
}
