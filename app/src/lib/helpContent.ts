import type { NavTab } from "@/lib/activeTabStore";
import type { Language } from "@/lib/settingsStore";

export interface GamerMission {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  actionLabel: string;
  tab?: NavTab;
  actionKind?: "copy_web_url";
}

export interface HelpFaqItem {
  id: string;
  tag:
    | "PIN"
    | "Mods"
    | "Phone"
    | "Controls"
    | "Steam"
    | "Clips"
    | "Security"
    | "Settings";
  question: string;
  answer: string;
  actionTab?: NavTab;
  actionLabel?: string;
}

export interface QuickCommandItem {
  id: string;
  label: string;
  description: string;
  command: string;
}

export const GITHUB_ISSUES_URL =
  "https://github.com/Viet281101/SteamdeckController/issues";

const MISSIONS_EN: GamerMission[] = [
  {
    id: "remote-type",
    title: "Type Passwords & Use Touchpad / Mouse in Game",
    subtitle:
      "Paste long logins, use Touchpad & soft keyboard on your phone or Pointer Lock on laptop, and press Steam / (...) / OSK without leaving Gaming Mode.",
    badge: "Controls",
    actionLabel: "Open Remote",
    tab: "remote",
  },
  {
    id: "install-mods",
    title: "Install Mods, Localization & Backup Saves",
    subtitle:
      "Drag & drop .zip mods (with smart root-folder detection & 1-click rollback), edit Launch Options with 1-click Restart Steam, and back up Proton saves.",
    badge: "Mods & Saves",
    actionLabel: "Open Games & Mods",
    tab: "games",
  },
  {
    id: "gameplay-clips",
    title: "Record Gameplay & Export Editor-Ready .mp4",
    subtitle:
      "Trigger Steam Game Recording remotely (Ctrl+F11 / Ctrl+F12), quick-trim highlights on your Deck, and download .mp4 ready for Premiere, Kdenlive, or CapCut.",
    badge: "Clips",
    actionLabel: "Open Clips",
    tab: "recordings",
  },
  {
    id: "scan-protect",
    title: "Scan Mod Files & Lock Public Wi-Fi Pairing",
    subtitle:
      "Check SHA-256 hashes & VirusTotal (hash-only) before deploying mods, toggle Pairing Lock on public Wi-Fi, and inspect Audit Log & Deck Exposure.",
    badge: "Security",
    actionLabel: "Open Security",
    tab: "security",
  },
  {
    id: "apps-vpn",
    title: "Install GE-Proton, Flatpaks or Toggle VPN",
    subtitle:
      "1-click install GE-Proton into compatibilitytools.d, manage Flathub apps & AppImages, or switch VPN Gate servers from your couch.",
    badge: "Apps & Proton",
    actionLabel: "Open Apps",
    tab: "apps",
  },
  {
    id: "use-phone",
    title: "Control Your Deck From a Phone",
    subtitle:
      "Zero app install required. Open your Deck's LAN link in Safari or Chrome on any phone or tablet on the same Wi-Fi.",
    badge: "Zero Install",
    actionLabel: "Copy Phone Link",
    actionKind: "copy_web_url",
  },
  {
    id: "free-space",
    title: "Free Up SSD / microSD Space",
    subtitle:
      "See what's filling your storage and safely wipe leftover files from uninstalled games without touching Non-Steam saves.",
    badge: "Storage",
    actionLabel: "Open Maintenance",
    tab: "maintenance",
  },
  {
    id: "customize-app",
    title: "Customize Theme, Font Scale & Language",
    subtitle:
      "Switch between English & Vietnamese, pick from 5 themes (OLED Black, Deck Orange, Clean Light...), and tune UI scale from 80% to 130%.",
    badge: "Settings",
    actionLabel: "Open Settings",
    tab: "settings",
  },
];

const MISSIONS_VI: GamerMission[] = [
  {
    id: "remote-type",
    title: "Gõ mật khẩu & Dùng Touchpad / Chuột trong game",
    subtitle:
      "Dán tài khoản/mật khẩu dài, dùng bàn rê cảm ứng & bàn phím trên điện thoại hoặc khóa chuột laptop, bấm nút Steam / (...) / OSK ngay trong Gaming Mode.",
    badge: "Điều khiển",
    actionLabel: "Mở Điều khiển",
    tab: "remote",
  },
  {
    id: "install-mods",
    title: "Cài Mod, Việt hóa & Sao lưu Save Game",
    subtitle:
      "Kéo thả file .zip mod (tự nhận diện thư mục bọc ngoài & hoàn tác 1-click), sửa Launch Options kèm nút Khởi động lại Steam 1 chạm và backup save Proton.",
    badge: "Mod & Save",
    actionLabel: "Mở Game & Mod",
    tab: "games",
  },
  {
    id: "gameplay-clips",
    title: "Quay Gameplay & Xuất .mp4 chuẩn dựng phim",
    subtitle:
      "Bật/tắt Steam Game Recording từ xa (Ctrl+F11 / Ctrl+F12), cắt nhanh highlight ngay trên Deck và tải .mp4 edit mượt trên Premiere, Kdenlive, CapCut.",
    badge: "Quay Clip",
    actionLabel: "Mở Quay Clip",
    tab: "recordings",
  },
  {
    id: "scan-protect",
    title: "Quét mã độc Mod & Khóa ghép đôi Wi-Fi công cộng",
    subtitle:
      "Kiểm tra SHA-256 & VirusTotal (chỉ gửi mã hash) trước khi cài mod, bật Khóa ghép đôi ở quán cafe và xem Audit Log / Exposure Check.",
    badge: "Bảo mật",
    actionLabel: "Mở Bảo mật",
    tab: "security",
  },
  {
    id: "apps-vpn",
    title: "Cài GE-Proton, Flatpak hoặc bật VPN",
    subtitle:
      "Tải thẳng GE-Proton vào compatibilitytools.d không cần ProtonUp-Qt, cài ứng dụng Flathub/AppImage hoặc bật VPN Gate 1-click.",
    badge: "Ứng dụng",
    actionLabel: "Mở Ứng dụng",
    tab: "apps",
  },
  {
    id: "use-phone",
    title: "Điều khiển Steam Deck từ điện thoại",
    subtitle:
      "Không cần cài app. Mở đường dẫn LAN của Deck bằng Safari/Chrome trên bất kỳ điện thoại hay máy tính bảng nào chung Wi-Fi.",
    badge: "Không cần cài",
    actionLabel: "Chép link điện thoại",
    actionKind: "copy_web_url",
  },
  {
    id: "free-space",
    title: "Giải phóng dung lượng SSD / microSD",
    subtitle:
      "Xem chi tiết bộ nhớ và dọn an toàn compatdata/shadercache của game đã gỡ mà vẫn bảo vệ save game Non-Steam.",
    badge: "Bộ nhớ",
    actionLabel: "Mở Bảo trì",
    tab: "maintenance",
  },
  {
    id: "customize-app",
    title: "Đổi Theme, Cỡ chữ & Ngôn ngữ (EN / VI)",
    subtitle:
      "Chuyển đổi Tiếng Anh / Tiếng Việt, chọn 5 chủ đề màu (OLED Black, Deck Cam, Sáng...) và kéo thanh tỉ lệ chữ 80%–130%.",
    badge: "Cài đặt",
    actionLabel: "Mở Cài đặt",
    tab: "settings",
  },
];

const FAQS_EN: HelpFaqItem[] = [
  {
    id: "forgot-pin",
    tag: "PIN",
    question: "I forgot my 6-digit PIN — where do I find it?",
    answer:
      "Open 'DeckController Info' right inside Steam Gaming Mode (added automatically during setup) to pop up your PIN and LAN address on screen. You can also change your PIN or enable Pairing Lock anytime in the Security tab.",
    actionTab: "security",
    actionLabel: "Go to Security",
  },
  {
    id: "mod-scanner-vt",
    tag: "Security",
    question: "How does the Mod & File Integrity Scanner work?",
    answer:
      "Drop any .zip mod, .exe, .dll, or .AppImage in the Security tab to compute SHA-256 hashes (including executable payloads inside .zip files). If you add a free VirusTotal API key, only the SHA-256 hash is sent — your files are never uploaded.",
    actionTab: "security",
    actionLabel: "Open Security",
  },
  {
    id: "clips-export-editors",
    tag: "Clips",
    question:
      "How do I export gameplay clips for Adobe Premiere, Kdenlive, or CapCut?",
    answer:
      "Enable Steam Game Recording in SteamOS Settings. Open the Clips tab to trigger recording/clips remotely, set optional Start/End seconds for Quick Trim, keep 'Editor-Ready CFR .mp4' checked, and export directly on the Deck before downloading.",
    actionTab: "recordings",
    actionLabel: "Open Clips",
  },
  {
    id: "mod-broke-game",
    tag: "Mods",
    question: "A mod or patch broke my game — how do I undo it?",
    answer:
      "Open Games & Mods, pick your game, scroll to Mod Deployment Backups, and click Restore. You can also back up and restore Proton save files as .zip archives in the Save Game Backup panel.",
    actionTab: "games",
    actionLabel: "Go to Games & Mods",
  },
  {
    id: "ge-proton-restart",
    tag: "Steam",
    question:
      "I installed GE-Proton, added an AppImage, or edited Launch Options — why isn't it in Steam?",
    answer:
      "Steam only reloads compatibility tools, Non-Steam shortcuts, and launch options on restart. Click the 1-click 'Restart Steam' button shown right in the banner (or use Power → Restart Steam on your Deck).",
  },
  {
    id: "power-user-mode",
    tag: "Settings",
    question:
      "Where are Terminal, Notable System Logs, AI Advisor, and Deck Exposure?",
    answer:
      "To keep the default interface clean for everyday gaming, sysadmin tools are tucked behind Power User / Advanced Mode. Open Settings → General & Language, turn on 'Power User / Advanced Mode', and click Apply Changes.",
    actionTab: "settings",
    actionLabel: "Open Settings",
  },
  {
    id: "ui-font-theme",
    tag: "Settings",
    question: "Text looks too small or too large on my monitor or phone?",
    answer:
      "Open Settings → Appearance, drag the Font Size & UI Scale slider (80%–130%), pick your favorite theme or accent color, and click Apply Changes to confirm.",
    actionTab: "settings",
    actionLabel: "Open Settings",
  },
  {
    id: "pointer-lock-esc",
    tag: "Controls",
    question: "My mouse cursor is trapped in the Remote tab — how do I exit?",
    answer:
      "Just press the Esc key once to release your mouse cursor. Held keys and buttons are also released automatically if you switch windows.",
  },
  {
    id: "phone-local-hostname",
    tag: "Phone",
    question: "steamdeck.local:39420 won't open on my phone?",
    answer:
      "Some Android browsers don't support '.local' links. Use the direct IP link shown in the Phone & Setup tab (for example http://192.168.1.95:39420/) instead.",
  },
  {
    id: "steamos-updates",
    tag: "Steam",
    question: "Will a SteamOS update erase this app or my backups?",
    answer:
      "No! Everything (deck-agent, config, audit log, mod/save backups, and exported clips) stays safely inside /home/deck/ and survives SteamOS system updates automatically.",
  },
];

const FAQS_VI: HelpFaqItem[] = [
  {
    id: "forgot-pin",
    tag: "PIN",
    question: "Quên mã PIN 6 số thì xem lại ở đâu?",
    answer:
      "Mở 'DeckController Info' ngay trong Steam Gaming Mode để hiện mã PIN và địa chỉ LAN lên màn hình. Bạn cũng có thể đổi PIN hoặc bật Khóa ghép đôi (Wi-Fi công cộng) trong tab Bảo mật.",
    actionTab: "security",
    actionLabel: "Mở Bảo mật",
  },
  {
    id: "mod-scanner-vt",
    tag: "Security",
    question: "Tính năng Quét mã độc Mod / File hoạt động thế nào?",
    answer:
      "Kéo thả file .zip mod, .exe, .dll hoặc .AppImage vào tab Bảo mật để tính mã băm SHA-256 (tự soi cả file thực thi bên trong file .zip). Nếu nhập VirusTotal API key miễn phí, app chỉ gửi mã hash để tra cứu — tuyệt đối không upload file gốc.",
    actionTab: "security",
    actionLabel: "Mở Bảo mật",
  },
  {
    id: "clips-export-editors",
    tag: "Clips",
    question:
      "Làm sao xuất clip chơi game để edit bằng Premiere, Kdenlive hay CapCut?",
    answer:
      "Bật Steam Game Recording trong cài đặt SteamOS. Mở tab Quay Clip để bật/tắt quay từ xa, nhập giây Bắt đầu/Kết thúc nếu muốn cắt gọn highlight ngay trên Deck, giữ chọn 'Chuẩn dựng phim CFR .mp4' rồi nhấn Xuất .mp4 và tải về.",
    actionTab: "recordings",
    actionLabel: "Mở Quay Clip",
  },
  {
    id: "mod-broke-game",
    tag: "Mods",
    question: "Cài mod hoặc Việt hóa làm lỗi game thì khôi phục sao?",
    answer:
      "Mở Game & Mod, chọn game, kéo xuống mục Mod Deployment Backups và nhấn Restore để hoàn tác 1-click. Bạn cũng có thể sao lưu/khôi phục file save Proton ra file .zip ngay bên dưới.",
    actionTab: "games",
    actionLabel: "Mở Game & Mod",
  },
  {
    id: "ge-proton-restart",
    tag: "Steam",
    question:
      "Đã cài GE-Proton, thêm AppImage hoặc lưu Launch Options nhưng chưa thấy trong Steam?",
    answer:
      "Steam chỉ đọc lại GE-Proton, lối tắt Non-Steam và Launch Options sau khi khởi động lại. Hãy bấm trực tiếp nút 'Khởi động lại Steam' 1 chạm ngay trên thanh thông báo (hoặc Power → Restart Steam trên Deck).",
  },
  {
    id: "power-user-mode",
    tag: "Settings",
    question:
      "Terminal, Nhật ký hệ thống (System Logs), Cố vấn AI và Deck Exposure nằm ở đâu?",
    answer:
      "Để giao diện mặc định gọn gàng cho việc chơi game, các công cụ kỹ thuật được ẩn sau Chế độ Nâng cao. Vào Cài đặt → Chung & Ngôn ngữ, bật 'Chế độ Nâng cao (Power User)' rồi bấm Áp dụng thay đổi.",
    actionTab: "settings",
    actionLabel: "Mở Cài đặt",
  },
  {
    id: "ui-font-theme",
    tag: "Settings",
    question: "Chữ bị nhỏ hoặc to quá trên màn hình máy tính / điện thoại?",
    answer:
      "Vào Cài đặt → Giao diện & Theme, kéo thanh trượt Cỡ chữ & Tỉ lệ giao diện (80%–130%), chọn Theme yêu thích rồi nhấn Áp dụng để xác nhận.",
    actionTab: "settings",
    actionLabel: "Mở Cài đặt",
  },
  {
    id: "pointer-lock-esc",
    tag: "Controls",
    question:
      "Con trỏ chuột bị khóa trong tab Điều khiển thì thoát ra thế nào?",
    answer:
      "Nhấn phím Esc một lần để thả chuột. Các phím đang giữ cũng tự động nhả khi bạn chuyển cửa sổ.",
  },
  {
    id: "phone-local-hostname",
    tag: "Phone",
    question: "Không mở được steamdeck.local:39420 trên điện thoại?",
    answer:
      "Một số trình duyệt Android không hỗ trợ tên miền '.local'. Hãy dùng trực tiếp địa chỉ IP (ví dụ http://192.168.1.95:39420/) trong mục Phone & Setup.",
  },
  {
    id: "steamos-updates",
    tag: "Steam",
    question: "Cập nhật SteamOS có làm mất deck-agent hay bản sao lưu không?",
    answer:
      "Không! Toàn bộ binary, cấu hình, audit log, bản sao lưu mod/save và clip đã xuất đều nằm an toàn trong /home/deck/ nên không bị ảnh hưởng khi SteamOS cập nhật.",
  },
];

export function getGamerMissions(lang: Language): GamerMission[] {
  return lang === "vi" ? MISSIONS_VI : MISSIONS_EN;
}

export function getHelpFaqs(lang: Language): HelpFaqItem[] {
  return lang === "vi" ? FAQS_VI : FAQS_EN;
}

export const GAMER_MISSIONS = MISSIONS_EN;
export const HELP_FAQS = FAQS_EN;

export const QUICK_COMMANDS: QuickCommandItem[] = [
  {
    id: "update-agent",
    label: "Install or Update on Steam Deck",
    description:
      "Run in Steam Deck Konsole to install or update (keeps your PIN & paired devices).",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash",
  },
  {
    id: "show-info",
    label: "Show PIN & LAN Address",
    description: "Prints your 6-digit PIN and browser links.",
    command: "~/.local/bin/deck-agent info",
  },
  {
    id: "uninstall-agent",
    label: "Uninstall deck-agent",
    description:
      "Removes the background service while keeping your mod backups safe.",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash -s -- --uninstall",
  },
];
