export type NavTab =
  | "home"
  | "remote"
  | "apps"
  | "vpn"
  | "games"
  | "recordings"
  | "maintenance"
  | "security"
  | "terminal"
  | "settings"
  | "help";

let currentActiveTab: NavTab = "home";

export function setCurrentActiveTab(tab: NavTab): void {
  currentActiveTab = tab;
}

export function getCurrentActiveTab(): NavTab {
  return currentActiveTab;
}
