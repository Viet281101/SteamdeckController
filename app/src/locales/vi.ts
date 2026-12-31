import type { TranslationKey } from "./en";

export const vi: Record<TranslationKey, string> = {
  // Navigation & Shell
  "nav.home": "Tổng quan",
  "nav.remote": "Điều khiển",
  "nav.apps": "Ứng dụng",
  "nav.vpn": "VPN",
  "nav.games": "Game & Mod",
  "nav.recordings": "Quay Clip",
  "nav.maintenance": "Bảo trì",
  "nav.security": "Bảo mật",
  "nav.terminal": "Terminal",
  "nav.settings": "Cài đặt",
  "nav.help": "Hướng dẫn",
  "nav.openMenu": "Mở menu điều hướng",
  "nav.closeMenu": "Đóng menu điều hướng",
  "nav.loadingView": "Đang tải giao diện...",

  // Header & Connection Status
  "header.connected": "Đã kết nối",
  "header.reconnecting": "Đang kết nối lại...",
  "header.disconnected": "Mất kết nối",
  "header.retry": "Thử lại",
  "header.retryNow": "Thử lại ngay",
  "header.disconnect": "Ngắt kết nối",
  "header.switchDeck": "Đổi thiết bị",
  "header.reconnectBanner":
    "Mất kết nối tới {host}. Đang tự động kết nối lại mà vẫn giữ nguyên trạng thái làm việc...",
  "header.batteryChargeLimit": "Đang cắm sạc (Giới hạn pin)",
  "header.battery": "Pin",
  "header.cpuGpuTemp": "Nhiệt độ CPU / GPU",
  "header.ramUsage": "Dung lượng RAM",

  // Common actions
  "common.refresh": "Làm mới",
  "common.cancel": "Hủy",
  "common.save": "Lưu",
  "common.delete": "Xóa",
  "common.install": "Cài đặt",
  "common.uninstall": "Gỡ bỏ",
  "common.update": "Cập nhật",
  "common.connect": "Kết nối",
  "common.disconnect": "Ngắt kết nối",
  "common.close": "Đóng",
  "common.loading": "Đang tải...",
  "common.enabled": "Đang bật",
  "common.disabled": "Đang tắt",
  "common.open": "Mở",
  "common.back": "Quay lại",
  "common.restartSteam": "Khởi động lại Steam",
  "common.confirmRestartSteam": "Xác nhận khởi động lại Steam?",
  "common.restartingSteam": "Đang khởi động lại...",
  "common.steamRestarted": "Đang mở lại Steam",
  "common.reset": "Đặt lại",

  // Connection Gate
  "gate.subtitle":
    "Điều khiển, cài mod và bảo trì Steam Deck qua mạng LAN mà không cần thoát Gaming Mode.",
  "gate.embeddedBadge": "Giao diện Web LAN tích hợp",
  "gate.connectBtn": "Kết nối tới Steam Deck",
  "gate.scanning": "Đang quét mạng LAN tìm Steam Deck...",
  "gate.connecting": "Đang kết nối...",
  "gate.reconnectSaved": "Kết nối lại tới {host}",
  "gate.discoveredTitle": "Steam Deck tìm thấy trong mạng LAN",
  "gate.noDecksFound":
    "Không tự tìm thấy Steam Deck trong mạng LAN. Hãy kiểm tra deck-agent đang chạy hoặc nhập địa chỉ thủ công bên dưới.",
  "gate.manualToggle": "Nhập địa chỉ & cổng thủ công",
  "gate.hostLabel": "Địa chỉ Deck (host:port)",
  "gate.hostPlaceholder": "steamdeck.local:39420 hoặc 192.168.1.50:39420",
  "gate.pairTitle": "Ghép đôi với Steam Deck",
  "gate.pairDesc":
    "Nhập mã PIN 6 số đã cấu hình trên {host} để cấp quyền cho thiết bị này.",
  "gate.pinPlaceholder": "Mã PIN 6 số",
  "gate.pairBtn": "Ghép đôi & Kết nối",
  "gate.pairing": "Đang ghép đôi...",
  "gate.rateLimited":
    "Nhập sai quá nhiều lần. Vui lòng thử lại sau {seconds}s.",
  "gate.setupToggle": "Hướng dẫn cài đặt",
  "gate.setupTitle": "Cài đặt Steam Deck lần đầu",
  "gate.setupHint":
    "Mở Konsole trên Steam Deck (Desktop Mode) và chạy lệnh 1 dòng bên dưới. Bạn có thể tự đặt mã PIN 6 số trong lúc cài:",
  "gate.copy": "Sao chép",
  "gate.copied": "Đã chép",
  "gate.target": "Đích kết nối",
  "gate.lockedOut": "Bị tạm khóa ({seconds}s)",
  "gate.lastConnected": "Kết nối gần nhất",
  "gate.foundOnLan": "Tìm thấy trong mạng LAN",
  "gate.foundNamedOnLan": "Đã tìm thấy {name} trong mạng LAN",
  "gate.connectToHost": "Kết nối tới {host}",
  "gate.connectingToDeck": "Đang kết nối tới Steam Deck...",
  "gate.autoDiscoverNeedsDesktop":
    "Tự động quét LAN chỉ hỗ trợ trên ứng dụng Desktop (Tauri). Hãy nhập địa chỉ Deck bên dưới.",
  "gate.pairHint":
    "Nhập mã PIN 6 số đã thiết lập trên Deck. Quên mã PIN? Mở DeckController Info trong Gaming Mode hoặc chạy `deck-agent info` trên Deck.",
  "gate.errInvalidPin":
    "Mã PIN không đúng — mở DeckController Info trong Gaming Mode để kiểm tra lại mã 6 số rồi thử lại.",
  "gate.errPairingLocked":
    "Steam Deck đang bật Khóa ghép đôi (Chế độ Wi-Fi công cộng). Hãy mở khóa từ một thiết bị đã kết nối trước đó.",
  "gate.errRateLimited":
    "Nhập sai mã PIN quá nhiều lần. Vui lòng đợi hết thời gian tạm khóa rồi thử lại.",
  "gate.errSessionExpired":
    "Phiên kết nối của thiết bị này đã hết hạn hoặc bị thu hồi. Nhập mã PIN 6 số để ghép đôi lại.",

  // Settings View
  "settings.title": "Cài đặt",
  "settings.subtitle":
    "Tùy chỉnh ngôn ngữ, chủ đề, thông số hiển thị và hành vi kết nối.",
  "settings.catGeneral": "Chung & Ngôn ngữ",
  "settings.catAppearance": "Giao diện & Theme",
  "settings.catDisplay": "Hiển thị & Thông số",
  "settings.catConnection": "Kết nối",
  "settings.catAbout": "Thông tin",
  "settings.langSectionTitle": "Ngôn ngữ & Bản địa hóa",
  "settings.langSectionDesc":
    "Chọn ngôn ngữ hiển thị rồi bấm Áp dụng thay đổi để chuyển đổi mà không làm gián đoạn kết nối hiện tại.",
  "settings.interfaceLanguage": "Ngôn ngữ giao diện",
  "settings.langNote":
    "Nhật ký hệ thống (journalctl), đầu ra Terminal và mã lỗi gốc từ SteamOS được giữ nguyên tiếng Anh để chẩn đoán chính xác.",
  "settings.advancedModeLabel": "Chế độ Nâng cao (Power User)",
  "settings.advancedModeDesc":
    "Hiển thị thêm các công cụ kỹ thuật (Terminal, Cố vấn AI, Cổng mạng & RootFS, Xuất JSON). Tắt đi để giao diện gọn gàng, tập trung chơi game.",
  "settings.appearanceSectionTitle": "Giao diện & Chủ đề (Theme)",
  "settings.appearanceSectionDesc":
    "Chọn bảng màu chủ đề và màu nhấn tùy chọn cho toàn bộ ứng dụng.",
  "settings.themeLabel": "Chủ đề màu sắc",
  "settings.themeDesc":
    "Thay đổi màu nền, bề mặt thẻ và độ tương phản ngay lập tức không cần tải lại.",
  "settings.themeSteamDark": "Steam Dark (Mặc định)",
  "settings.themeOledBlack": "OLED Black (Đen thuần)",
  "settings.themeDeckAmber": "Deck OLED Cam",
  "settings.themeNordFrost": "Nord Frost",
  "settings.themeCleanLight": "Sáng (Clean Light)",
  "settings.accentLabel": "Màu nhấn (Accent)",
  "settings.accentDesc":
    "Dùng màu mặc định của chủ đề hoặc chọn màu nhấn riêng theo sở thích.",
  "settings.accentAuto": "Mặc định chủ đề",
  "settings.fontScaleLabel": "Cỡ chữ & Tỉ lệ giao diện",
  "settings.fontScaleDesc":
    "Điều chỉnh cỡ chữ và tỉ lệ hiển thị cho vừa mắt trên màn hình laptop, màn rời hoặc điện thoại.",
  "settings.fontScaleSm": "Nhỏ (90%)",
  "settings.fontScaleMd": "Mặc định (100%)",
  "settings.fontScaleLg": "Lớn (110%)",
  "settings.fontScaleXl": "Rất lớn (120%)",
  "settings.displaySectionTitle": "Hiển thị & Thông số hệ thống",
  "settings.displaySectionDesc":
    "Cấu hình đơn vị nhiệt độ và tần suất cập nhật thông số phần cứng trên thanh trạng thái.",
  "settings.tempUnitLabel": "Đơn vị nhiệt độ",
  "settings.tempUnitDesc":
    "Áp dụng cho thanh thông số trên cùng, bảng nhiệt độ ở Tổng quan và cảnh báo sức khỏe.",
  "settings.celsius": "Độ C (°C)",
  "settings.fahrenheit": "Độ F (°F)",
  "settings.pollIntervalLabel": "Chu kỳ cập nhật thông số",
  "settings.pollIntervalDesc":
    "Tần suất thanh trạng thái cập nhật pin, nhiệt độ CPU/GPU và RAM.",
  "settings.seconds": "{n} giây",
  "settings.connectionSectionTitle": "Kết nối & Bảo mật",
  "settings.connectionSectionDesc":
    "Kiểm soát hành vi tự động kết nối khi mở app và quản lý thiết bị đã ghép đôi.",
  "settings.autoConnectLabel": "Tự động kết nối khi mở ứng dụng",
  "settings.autoConnectDesc":
    "Tự động kết nối lại với Steam Deck đã ghép đôi gần nhất ngay khi khởi chạy.",
  "settings.manageSecurityLabel": "Thiết bị đã ghép đôi & Mã PIN",
  "settings.manageSecurityDesc":
    "Đổi mã PIN ghép đôi, xem danh sách thiết bị được phép hoặc thu hồi quyền truy cập.",
  "settings.openSecurityBtn": "Mở Bảo mật",
  "settings.aboutSectionTitle": "Thông tin SteamDeck Controller",
  "settings.appVersion": "Phiên bản ứng dụng",
  "settings.runtimeMode": "Chế độ chạy",
  "settings.runtimeTauri": "Ứng dụng Desktop (Tauri)",
  "settings.runtimeWeb": "Giao diện Web LAN tích hợp",
  "settings.connectedHost": "Địa chỉ đang kết nối",
  "settings.repository": "Mã nguồn GitHub",
  "settings.resetDefaults": "Khôi phục mặc định",
  "settings.savedNotice":
    "Các thiết lập được lưu cục bộ trên thiết bị này sau khi bấm Áp dụng.",
  "settings.unsavedCount": "Có {count} thay đổi chưa áp dụng",
  "settings.noChanges": "Đã áp dụng mọi cài đặt",
  "settings.discardBtn": "Hoàn tác",
  "settings.applyBtn": "Áp dụng",
  "settings.confirmTitle": "Xác nhận áp dụng cài đặt?",
  "settings.confirmDesc":
    "Kiểm tra lại các thay đổi bên dưới trước khi áp dụng cho ứng dụng:",
  "settings.confirmApplyBtn": "Xác nhận & Áp dụng",

  // Health Insights
  "insights.storageCriticalTitle": "Bộ nhớ sắp đầy nghiêm trọng trên {label}",
  "insights.storageCriticalSummary":
    "Chỉ còn {free} ({pct}%) trống trên {label}. SteamOS và shader cache có thể lỗi khi cập nhật.",
  "insights.storageCriticalAction":
    "Dọn dẹp compatdata/shadercache mồ côi hoặc gỡ bớt game không dùng.",
  "insights.openMaintenance": "Mở Bảo trì",
  "insights.storageWarnTitle": "{label} đang dần đầy",
  "insights.storageWarnSummary": "Còn trống {free} ({pct}%) trên tổng {total}.",
  "insights.storageWarnAction":
    "Kiểm tra phân bổ bộ nhớ và dọn các Proton prefix thừa.",
  "insights.inspectStorage": "Xem bộ nhớ",
  "insights.batteryWearTitle": "Phát hiện chai pin (còn {pct}% sức khỏe)",
  "insights.batteryWearSummaryExact":
    "Dung lượng sạc đầy hiện tại là {full} Wh so với thiết kế {design} Wh.",
  "insights.batteryWearSummaryFallback":
    "Dung lượng sạc đầy đã giảm dưới 80% so với dung lượng thiết kế ban đầu.",
  "insights.batteryWearAction":
    "Tránh để máy ở 100% pin trong môi trường nóng, hoặc hiệu chuẩn lại pin nếu phần trăm nhảy bất thường.",
  "insights.batteryWarmTitle": "Nhiệt độ pin khá cao ({temp})",
  "insights.batteryWarmCharging":
    "Nhiệt độ pin cao khi đang sạc sẽ làm giảm tuổi thọ cell pin nhanh hơn.",
  "insights.batteryWarmIdle":
    "Nhiệt độ pin đang cao hơn ngưỡng hoạt động bình thường.",
  "insights.batteryWarmAction":
    "Đảm bảo khe hút gió mặt lưng thông thoáng và tránh đặt máy lên bề mặt mềm (chăn, gối).",
  "insights.batteryLowTitle": "Pin yếu ({pct}%)",
  "insights.batteryLowSummary": "Steam Deck sắp hết pin khi chưa cắm sạc.",
  "insights.batteryLowAction":
    "Cắm sạc USB-C PD trước khi cập nhật Flatpak lớn hoặc cài đặt mod.",
  "insights.thermalCriticalTitle": "Nhiệt độ APU rất cao ({temp})",
  "insights.thermalCriticalSummary": "CPU {cpu} / GPU {gpu}{fan}.",
  "insights.thermalCriticalAction":
    "Kiểm tra bụi ở khe tản nhiệt hoặc giảm giới hạn TDP trong Quick Access của SteamOS.",
  "insights.openTerminal": "Mở Terminal",
  "insights.thermalWarnTitle": "Nhiệt độ APU tăng cao ({temp})",
  "insights.thermalWarnSummary": "CPU {cpu} / GPU {gpu} dưới mức tải hiện tại.",
  "insights.thermalWarnAction":
    "Theo dõi tốc độ quạt và kiểm tra luồng gió nếu nhiệt độ tiếp tục tăng.",
  "insights.nvmeHotTitle": "SSD NVMe đang nóng ({temp})",
  "insights.nvmeHotSummary":
    "Nhiệt độ ổ SSD trong máy đang tiệm cận ngưỡng giảm xung bảo vệ.",
  "insights.nvmeHotAction":
    "Để máy hạ nhiệt sau khi tải game lớn hoặc truyền nhiều dữ liệu liên tục.",
  "insights.ramHighTitle": "Mức sử dụng RAM cao ({pct}%)",
  "insights.ramHighSummary": "Đang dùng {used} GB trên tổng {total} GB.",
  "insights.ramHighAction":
    "Đóng bớt ứng dụng chạy nền hoặc tab trình duyệt để tránh crash game do tràn RAM.",
  "insights.gpuErrorsTitle": "Phát hiện lỗi driver GPU gần đây ({count}×)",
  "insights.gpuErrorsAction":
    "Kiểm tra xem game hoặc phiên bản Proton nào gây reset amdgpu; xem chi tiết log trong Terminal.",
  "insights.inspectTerminal": "Kiểm tra trong Terminal",
  "insights.storageErrorsTitle":
    "Phát hiện lỗi đọc/ghi bộ nhớ hoặc thẻ microSD ({count}×)",
  "insights.storageErrorsAction":
    "Sao lưu save game quan trọng và kiểm tra sức khỏe thẻ microSD hoặc hệ thống tệp.",
  "insights.checkStorage": "Kiểm tra bộ nhớ",
  "insights.oomEventsTitle": "Ghi nhận sự kiện tràn bộ nhớ OOM ({count}×)",
  "insights.oomEventsAction":
    "Giảm chất lượng texture trong game hoặc kiểm tra swap trên SteamOS.",
  "insights.thermalLogsTitle": "Ghi nhận cảnh báo quá nhiệt ({count}×)",
  "insights.thermalLogsAction":
    "Kiểm tra tốc độ quạt và vệ sinh khe hút gió nếu máy thường xuyên bị giảm xung.",
  "insights.healthyTitle": "Steam Deck đang hoạt động ổn định",
  "insights.healthySummary":
    "Dung lượng trống, sức khỏe pin, nhiệt độ và nhật ký hệ thống gần đây đều nằm trong ngưỡng bình thường.",
  "insights.healthyAction":
    "Bạn có thể xuất Diagnostics Snapshot (JSON) bất kỳ lúc nào để lưu mốc theo dõi hoặc phân tích lỗi.",

  // Home View
  "home.title": "Tổng quan thiết bị",
  "home.loadingDiagnostics": "Đang tải thông số chẩn đoán Steam Deck...",
  "home.updateRequired": "Cần cập nhật deck-agent để dùng Tổng quan",
  "home.unableToLoad": "Không thể tải dữ liệu tổng quan",
  "home.goToRemote": "Mở Điều khiển",
  "home.exportSnapshot": "Xuất JSON",
  "home.exportTooltip":
    "Xuất Diagnostics Snapshot (JSON) để chẩn đoán lỗi hoặc dùng với AI Advisor",
  "home.refreshTooltip": "Làm mới chẩn đoán",
  "home.vpnOff": "VPN Tắt",
  "home.storageBtn": "Bộ nhớ",
  "home.healthInsights": "Đánh giá sức khỏe Deck",
  "home.localDiagnosticsBadge": "Chẩn đoán cục bộ · Sẵn sàng AI",
  "home.tipPrefix": "Gợi ý: ",
  "home.inspect": "Kiểm tra",
  "home.batteryPower": "Pin & Nguồn điện",
  "home.healthPct": "{pct}% Sức khỏe",
  "home.healthNa": "Chưa rõ pin",
  "home.powerDraw": "Công suất",
  "home.cycleCount": "Số chu kỳ sạc",
  "home.capacity": "Dung lượng",
  "home.batteryTemp": "Nhiệt độ pin",
  "home.batteryStatusLimit": "Đang cắm sạc (Giới hạn pin)",
  "home.batteryStatusFull": "Đang cắm sạc (Đầy)",
  "home.batteryStatusCharging": "Đang sạc",
  "home.batteryStatusDischarging": "Đang dùng pin",
  "home.batteryStatusUnknown": "Không rõ",
  "home.thermalsFan": "Nhiệt độ & Quạt",
  "home.loadAvg": "Tải hệ thống",
  "home.hideSensors": "Ẩn cảm biến hwmon",
  "home.showSensors": "Hiện tất cả cảm biến hwmon ({count})",
  "home.memoryStorage": "RAM & Bộ nhớ",
  "home.cleanup": "Dọn dẹp",
  "home.freeSpace": "Trống {size}",
  "home.gamesHighlights": "Thư viện game nổi bật",
  "home.installedCount": "{count} đã cài",
  "home.recentGames": "Chơi gần đây",
  "home.mostPlayed": "Chơi nhiều nhất",
  "home.allGames": "Tất cả game",
  "home.noGamesFound": "Không tìm thấy game Steam nào đã cài.",
  "home.noPlaytime": "Chưa ghi nhận giờ chơi",
  "home.notableLogs": "Nhật ký hệ thống đáng chú ý (7 ngày qua)",
  "home.logsScannedBadge": "{notable} nổi bật · đã quét {scanned} ({source})",
  "home.noNotableLogs":
    "Không có lỗi hệ thống hay cảnh báo phần cứng đáng chú ý nào trong 7 ngày qua.",
  "home.disconnected":
    "Kết nối tới Steam Deck để xem thông số chẩn đoán trực tiếp.",

  // Remote Input View
  "remote.title": "Điều khiển từ xa",
  "remote.subtitle":
    "Gõ phím trực tiếp, dán nội dung clipboard hoặc điều khiển chuột và nút Deck ngay trong Gaming Mode.",
  "remote.mouseControl": "Điều khiển chuột",
  "remote.pasteSend": "Dán & Gửi",
  "remote.deckControls": "Phím ảo Steam Deck",

  // Apps View
  "apps.title": "Ứng dụng & Trình khởi chạy",
  "apps.subtitle":
    "Cài ứng dụng Flathub hoặc thêm AppImage thành Non-Steam Game mà không cần rời Gaming Mode.",
  "proton.title": "Quản lý GE-Proton",
  "proton.subtitle":
    "Tải và quản lý trực tiếp các bản Proton-GE vào compatibilitytools.d mà không cần mở ProtonUp-Qt.",
  "proton.installedCount": "{count} đã cài",
  "proton.fetchReleases": "Kiểm tra bản mới",
  "proton.installedTab": "Đã cài đặt",
  "proton.availableTab": "Bản phát hành mới",
  "proton.noInstalled":
    "Chưa cài công cụ tương thích nào trong compatibilitytools.d.",
  "proton.loadReleasesHint":
    "Nhấn 'Kiểm tra bản mới' để tải danh sách GE-Proton mới nhất từ GitHub.",
  "proton.installedBadge": "Đã cài",
  "proton.restartHint":
    "Khởi động lại Steam sau khi cài bản GE-Proton mới để chọn được trong mục Compatibility của game.",

  // VPN View
  "vpn.title": "OpenVPN & VPN Gate",
  "vpn.subtitle":
    "Nhập hồ sơ .ovpn và bật/tắt kết nối VPN ngay trong Gaming Mode.",

  // Games & Mods View
  "games.title": "Game & Mod",
  "games.subtitle":
    "Quản lý game Steam & Non-Steam, Launch Options, cấu hình mod và bản Việt hóa có sao lưu tự động.",
  "saves.title": "Sao lưu & Khôi phục Save Game",
  "saves.subtitle":
    "Sao lưu các thư mục save trong Proton prefix (Documents, Saved Games, AppData) thành file .zip — rất hữu ích cho game Non-Steam hoặc không có Steam Cloud.",
  "saves.backupNow": "Sao lưu Save",
  "saves.noPrefix":
    "Chưa tìm thấy Proton prefix (compatdata) cho game này. Hãy mở game ít nhất 1 lần.",
  "saves.noBackups": "Chưa có bản sao lưu save nào cho game này.",
  "saves.restore": "Khôi phục",
  "saves.download": "Tải .zip",
  "advisor.title": "Trợ lý AI chẩn đoán bảo trì",
  "advisor.subtitle":
    "Phân tích Diagnostics Snapshot và nhật ký lỗi bằng API chuẩn OpenAI hoặc Ollama chạy cục bộ.",
  "advisor.configure": "Cấu hình LLM",
  "advisor.analyzeBtn": "Phân tích sức khỏe Deck",
  "advisor.analyzing": "Đang phân tích chẩn đoán...",
  "advisor.endpointLabel": "API Endpoint (OpenAI-compatible / Ollama)",
  "advisor.modelLabel": "Tên Model",
  "advisor.apiKeyLabel": "API Key (để trống nếu dùng Ollama cục bộ)",
  "advisor.localHint":
    "Gọi trực tiếp từ máy của bạn — không tốn RAM trên Steam Deck. Cấu hình lưu cục bộ trên thiết bị này.",

  // Maintenance View
  "maintenance.title": "Bộ nhớ & Bảo trì",
  "maintenance.subtitle":
    "Xem chi tiết dung lượng SSD/microSD và dọn dẹp an toàn thư mục compatdata, shadercache thừa.",

  // Security View
  "security.title": "Bảo mật & Quyền truy cập",
  "security.subtitle":
    "Quản lý mã PIN ghép đôi, thiết bị được phép, kiểm tra mức độ phơi bày trên SteamOS và nhật ký bảo mật.",
  "security.pairingLockTitle": "Khóa ghép đôi (Chế độ Wi-Fi công cộng)",
  "security.pairingLockDesc":
    "Tạm chặn toàn bộ yêu cầu ghép đôi bằng PIN mới nhưng vẫn giữ các thiết bị đã ghép đôi hoạt động.",
  "security.pairingLockedBadge": "Đang khóa",
  "security.pairingOpenBadge": "Đang mở",
  "security.revokeOthersBtn": "Thu hồi mọi thiết bị khác",
  "security.revokeOthersConfirmTitle": "Thu hồi tất cả thiết bị khác?",
  "security.revokeOthersConfirmDesc":
    "Hành động này sẽ ngắt kết nối ngay lập tức {count} thiết bị khác và vô hiệu hóa token của chúng. Phiên hiện tại của bạn vẫn giữ nguyên.",
  "security.revokeOthersSuccess": "Đã thu hồi {count} thiết bị khác.",
  "security.exposureTitle": "Kiểm tra phơi bày hệ thống (Exposure Check)",
  "security.exposureDesc":
    "Trạng thái trực tiếp của dịch vụ SSH, khóa rootfs SteamOS và các cổng mạng đang mở.",
  "security.sshdStatus": "Dịch vụ SSH (sshd)",
  "security.sshdActive": "Đang chạy (Active)",
  "security.sshdInactive": "Đã tắt",
  "security.steamosReadonly": "Bảo vệ RootFS chỉ đọc (SteamOS)",
  "security.readonlyEnabled": "Đang bảo vệ (Read-Only)",
  "security.readonlyDisabled": "Đang mở ghi (Writable)",
  "security.readonlyUnknown": "Không rõ",
  "security.listeningPorts": "Các cổng đang lắng nghe ({count})",
  "security.lanExposed": "Mạng LAN",
  "security.localOnly": "Nội bộ",
  "security.auditTitle": "Nhật ký bảo mật Agent (Audit Log)",
  "security.auditDesc":
    "Nhật ký giới hạn dung lượng ghi lại các lần ghép đôi, đổi PIN, thu hồi thiết bị, mở Terminal và dọn dẹp.",
  "security.auditEmpty":
    "Chưa có sự kiện bảo mật hay bảo trì nào được ghi nhận.",
  "security.auditCount": "{count} / {max} sự kiện",
  "security.scannerTitle": "Quét toàn vẹn & Mã độc Mod / File",
  "security.scannerDesc":
    "Tính mã băm SHA-256 (tự soi .exe/.dll bên trong file mod .zip) và tùy chọn tra cứu VirusTotal chỉ bằng mã hash — không tốn RAM trên Deck.",
  "security.vtConfigured": "VirusTotal Sẵn sàng",
  "security.vtNotConfigured": "Chưa bật VirusTotal",
  "security.clamReady": "Có ClamAV",
  "security.vtConfigBtn": "Khóa VirusTotal",
  "security.vtKeyPlaceholder":
    "Dán VirusTotal v3 API key (chỉ tra cứu mã hash)",
  "security.vtKeyHint":
    "Chỉ gửi mã SHA-256 lên VirusTotal — tuyệt đối không upload file gốc. Key được lưu quyền 0600 trong cấu hình deck-agent.",
  "security.clearKey": "Xóa khóa",
  "security.dropZoneTitle":
    "Kéo thả file mod .zip, .exe, .dll hoặc .AppImage vào đây để quét",
  "security.dropZoneBtn": "Chọn file",
  "security.scanPathPlaceholder": "~/Downloads hoặc ~/Applications",
  "security.scanPathBtn": "Quét thư mục",
  "security.autoVtCheck": "Tự tra cứu VirusTotal",
  "security.useClamscan": "Chạy clamscan offline",
  "security.checkVtBtn": "Tra VT",
  "security.vtClean": "An toàn (0/{total})",
  "security.vtMalicious": "Nguy hiểm ({mal}/{total})",
  "security.vtSuspicious": "Đáng ngờ ({sus}/{total})",
  "security.vtNotFound": "Chưa có trên VT",
  "security.noExecutablesFound":
    "Không tìm thấy file thực thi hoặc file nén nào trong đường dẫn vừa quét.",

  // Terminal View
  "terminal.title": "Mini PTY Terminal",
  "terminal.subtitle":
    "Cửa sổ dòng lệnh tương tác trên Steam Deck qua WebSocket đã xác thực.",

  // Help View
  "help.title": "Hướng dẫn sử dụng",
  "help.subtitle":
    "Mọi thông tin cần thiết để kết nối, điều khiển, cài mod và bảo trì Steam Deck.",

  // Recordings View (Approach A: Steam Native Recording Companion)
  "rec.title": "Quay Gameplay & Xuất Clip",
  "rec.subtitle":
    "Bật/tắt Steam Game Recording từ xa, cắt nhanh highlight ngay trên Deck và xuất file .mp4 chuẩn dựng phim (Adobe Premiere, Kdenlive, CapCut).",
  "rec.toggleRecord": "Bắt đầu / Dừng quay (Ctrl+F11)",
  "rec.saveClip": "Lưu Clip (Ctrl+F12)",
  "rec.ffmpegReady": "Sẵn sàng ffmpeg",
  "rec.ffmpegMissing": "Chưa có ffmpeg",
  "rec.steamClipsTitle": "Bản ghi từ Steam Game Recording",
  "rec.noClips":
    "Chưa tìm thấy bản ghi Steam Game Recording nào. Hãy bật Game Recording trong cài đặt SteamOS rồi bấm Bắt đầu quay hoặc Lưu Clip.",
  "rec.exportsTitle": "Clip .mp4 đã xuất (Sẵn sàng dựng phim)",
  "rec.noExports":
    "Chưa có file .mp4 nào được xuất. Chọn một bản ghi Steam phía trên để cắt và xuất.",
  "rec.trimExportBtn": "Cắt & Xuất .mp4",
  "rec.startSecs": "Bắt đầu (giây)",
  "rec.endSecs": "Kết thúc (giây)",
  "rec.editorCompatible":
    "Chuẩn dựng phim CFR .mp4 (H.264 yuv420p + AAC — Premiere / Kdenlive / CapCut)",
  "rec.exportNow": "Xuất .mp4",
  "rec.exporting": "Đang xuất...",
  "rec.preview": "Xem thử",
  "rec.downloadMp4": "Tải .mp4",
  "rec.approachNote":
    "Sử dụng tính năng quay game phần cứng tích hợp sẵn của SteamOS (không làm tụt FPS khi chơi).",
  "rec.ffmpegMissingHint":
    "Không tìm thấy ffmpeg trên Deck — cần có ffmpeg để xuất clip .mp4 (SteamOS 3.6+ đã tích hợp sẵn).",

  // Remote Input View
  "remote.keyboardTitle": "Bàn phím trực tiếp & Dán nhanh",
  "remote.mobileTypePlaceholder":
    "Chạm vào đây để gõ trực tiếp lên Steam Deck...",
  "remote.mobileTypeHint":
    "Ký tự, Backspace và Enter được gửi ngay lập tức khi bạn gõ.",
  "remote.keyboardActive":
    "Đang thu bàn phím — gõ trực tiếp để gửi tới Steam Deck",
  "remote.keyboardClick": "Nhấn vào đây để nhập trực tiếp từ bàn phím laptop",
  "remote.pastePlaceholder": "Nhập hoặc dán URL, mật khẩu, hoặc lệnh...",
  "remote.send": "Gửi",
  "remote.pasteClipboardTitle": "Dán từ bộ nhớ tạm và gửi ngay",
  "remote.clipboardEmpty": "Bộ nhớ tạm đang trống.",
  "remote.clipboardInsecure":
    "Đọc clipboard trực tiếp cần ứng dụng Desktop (Tauri) hoặc HTTPS — hãy dán vào ô bên dưới rồi bấm Gửi.",
  "remote.clipboardBlocked":
    "Trình duyệt chặn đọc clipboard — hãy dán trực tiếp vào ô bên dưới.",
  "remote.mouseTitle": "Điều khiển chuột",
  "remote.touchpadTab": "Cảm ứng",
  "remote.pointerLockTab": "Khóa chuột",
  "remote.activeEsc": "Đang bật · Esc để thoát",
  "remote.standby": "Chờ",
  "remote.touchpadArea": "Bàn rê cảm ứng (Touchpad)",
  "remote.touchpadHint":
    "Vuốt 1 ngón để di chuyển · Chạm = Chuột trái · Chạm 2 ngón = Chuột phải · Vuốt 2 ngón = Cuộn",
  "remote.leftClick": "Chuột trái",
  "remote.rightClick": "Chuột phải",
  "remote.mouseControlling": "Đang điều khiển chuột Steam Deck",
  "remote.mouseActiveHint":
    "Di chuyển, bấm chuột (Trái / Phải / Giữa) hoặc cuộn tự do. Nhấn Esc để trả chuột về máy tính.",
  "remote.mouseStandbyHint":
    "Khóa chuột máy tính để điều khiển trực tiếp Steam Deck. Nhấn Esc bất cứ lúc nào để thoát.",
  "remote.sensitivity": "Độ nhạy:",
  "remote.virtualDeckTitle": "Nút bấm Steam Deck ảo",
  "remote.oskTitle": "Bật/tắt bàn phím ảo Steam (STEAM + X)",

  // Games & Mods View
  "games.connectPrompt":
    "Kết nối với Steam Deck để xem thư viện game Steam và chỉnh Launch Options.",
  "games.searchPlaceholder": "Tìm theo tên game hoặc AppID...",
  "games.filterAll": "Tất cả",
  "games.filterSsd": "SSD máy",
  "games.filterSd": "Thẻ microSD",
  "games.filterNonSteam": "Non-Steam",
  "games.showTools": "Hiện Proton / Runtime",
  "games.itemsSummary": "{shown} / {total} mục · {libs} thư viện",
  "games.installedTitle": "Game Steam đã cài",
  "games.scanning": "Đang quét thư viện Steam...",
  "games.noMatches": "Không tìm thấy game phù hợp.",
  "games.selectPrompt":
    "Chọn một game trong danh sách để xem thư mục, launch options, mod và file save.",
  "games.installDir": "Thư mục cài game",
  "games.protonPrefix": "Proton Prefix (compatdata)",
  "games.detected": "Đã nhận diện",
  "games.notCreated": "Chưa tạo",
  "games.launchOptionsTitle": "Steam Launch Options",
  "games.presetsLabel": "Mẫu nhanh:",
  "games.launchOptionsHint":
    "Bản sao lưu localconfig.vdf tự động lưu tại ~/.local/share/deck-agent/backups/ trước mỗi lần ghi.",
  "games.nonSteamHint":
    "Launch Options của game Non-Steam được lưu trong shortcuts.vdf (tự động sao lưu trước khi ghi).",

  // Mod Deploy & Mod Manager Panels
  "mods.deployTitle": "Cài Mod & Việt hóa an toàn",
  "mods.autoBackupBadge": "Tự động sao lưu",
  "mods.destRoot": "Thư mục đích",
  "mods.gameDir": "Thư mục game",
  "mods.protonPfx": "Proton pfx",
  "mods.optionalSubpath": "Thư mục con (tùy chọn)",
  "mods.dropPrompt": "Kéo thả file .zip mod/Việt hóa hoặc file lẻ vào đây",
  "mods.dropHint":
    "Mọi file gốc bị ghi đè đều được tự động sao lưu trước khi cài",
  "mods.replaceSelection": "Nhấn hoặc kéo thả file khác để thay thế",
  "mods.extractZip": "Giải nén file .zip",
  "mods.stripTopDir": "Bỏ 1 lớp thư mục bọc ngoài",
  "mods.detectedRootHint":
    'Phát hiện thư mục bọc ngoài {dir}/ — đã tự bật "Bỏ 1 lớp thư mục bọc ngoài" để giải nén thẳng vào thư mục game.',
  "mods.zeroOverwriteHint":
    "Không có file game gốc nào bị ghi đè (0 overwritten). Nếu vào game chưa thấy mod/Việt hóa, hãy bấm Khôi phục bản sao lưu bên dưới rồi kiểm tra lại thư mục con hoặc tùy chọn bỏ lớp thư mục ngoài.",
  "mods.deployBtn": "Cài vào {target}",
  "mods.deployingPct": "Đang cài ({pct}%)...",
  "mods.detectedTitle": "Mod & Loader đã phát hiện",
  "mods.backupsTitle": "Bản sao lưu cài Mod",
  "mods.noBackups": "Chưa có bản sao lưu mod nào cho game này.",
  "mods.restoreBtn": "Khôi phục",
  "mods.restoringBtn": "Đang khôi phục...",
  "mods.controlsTitle": "Bật/tắt Mod & Cài đặt nhanh",
  "mods.switchesSection": "Công tắc Mod 1 chạm",
  "mods.workshopSection": "Mod Steam Workshop",
  "mods.configsSection": "File cấu hình Mod",
  "mods.configBtn": "Cấu hình",

  // Flatpak Panel
  "flatpak.title": "Quản lý Flatpak (Flathub)",
  "flatpak.installedCount": "{count} đã cài",
  "flatpak.updateAll": "Cập nhật tất cả ({count})",
  "flatpak.upToDate": "Đã mới nhất",
  "flatpak.presetsLabel": "Ứng dụng phổ biến cho Steam Deck (cài 1 chạm)",
  "flatpak.searchPlaceholder":
    "Tìm trên Flathub (vd: vesktop, protonup, firefox)...",
  "flatpak.searching": "Đang tìm...",
  "flatpak.searchBtn": "Tìm kiếm",
  "flatpak.clearBtn": "Xóa",
  "flatpak.resultsTitle": "Kết quả Flathub ({count})",
  "flatpak.noResults": "Không tìm thấy ứng dụng Flatpak nào.",
  "flatpak.connectPrompt": "Kết nối Steam Deck để quản lý ứng dụng Flatpak.",
  "flatpak.empty": "Chưa có ứng dụng Flatpak nào.",
  "flatpak.updateBtn": "Cập nhật",
  "flatpak.installedBadge": "Đã cài",

  // AppImage Panel
  "appimage.title": "AppImage & Lối tắt Non-Steam",
  "appimage.savedCount": "{count} đã lưu",
  "appimage.dropPrompt": "Kéo thả file .AppImage vào đây hoặc nhấn để chọn",
  "appimage.dropDesc":
    "Tải thẳng vào {dir}, tự cấp quyền chmod +x và thêm vào Steam shortcuts.vdf",
  "appimage.shortcutName": "Tên lối tắt trong Steam (tùy chọn)",
  "appimage.registerCheckbox": "Thêm vào thư viện Non-Steam trong Gaming Mode",
  "appimage.uploadBtn": "Tải lên & Cài đặt",
  "appimage.uploadingPct": "Đang tải ({pct}%)...",
  "appimage.empty": "Chưa có file .AppImage nào trong {dir}.",

  // VPN View
  "vpn.activeBadge": "Đang bật: {name}",
  "vpn.offBadge": "VPN Tắt",
  "vpn.setupBtn": "Hướng dẫn",
  "vpn.connectBest": "Kết nối nhanh nhất",
  "vpn.connectingBest": "Đang kết nối...",
  "vpn.liveServersTitle": "Máy chủ VPN Gate trực tiếp (Đã đo ping từ Deck)",
  "vpn.reachableStats": "{reachable} kết nối được / {tested} đã thử",
  "vpn.refreshLive": "Làm mới danh sách",
  "vpn.fastestBadge": "#1 Nhanh nhất",
  "vpn.savedProfilesTitle": "Hồ sơ OpenVPN đã lưu & Nhập file .ovpn",
  "vpn.dropOvpn": "Kéo thả file .ovpn vào đây hoặc nhấn để nhập",
  "vpn.noSavedProfiles": "Chưa có hồ sơ OpenVPN nào được lưu.",
  "vpn.onLabel": "Bật",
  "vpn.offLabel": "Tắt",
};
