export type NavTab =
  "home" | "remote" | "apps" | "vpn" | "games" | "maintenance" | "terminal";

let currentActiveTab: NavTab = "home";

export function setCurrentActiveTab(tab: NavTab): void {
  currentActiveTab = tab;
}

export function getCurrentActiveTab(): NavTab {
  return currentActiveTab;
}
