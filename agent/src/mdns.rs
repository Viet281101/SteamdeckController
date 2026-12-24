use anyhow::{Context, Result};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use std::collections::HashMap;
use tracing::info;

const SERVICE_TYPE: &str = "_deckcontrol._tcp.local.";

pub struct MdnsAdvertiser {
    daemon: ServiceDaemon,
    fullname: String,
}

impl MdnsAdvertiser {
    pub fn start(device_name: &str, port: u16) -> Result<Self> {
        let daemon = ServiceDaemon::new().context("failed to start mDNS daemon")?;
        let host = format!("{device_name}.local.");
        let mut properties = HashMap::new();
        properties.insert("version".to_string(), "1".to_string());
        properties.insert("hostname".to_string(), device_name.to_string());

        let service_info = ServiceInfo::new(
            SERVICE_TYPE,
            device_name,
            &host,
            "",
            port,
            Some(properties),
        )
        .context("failed to create mDNS ServiceInfo")?
        .enable_addr_auto();

        let fullname = service_info.get_fullname().to_string();
        daemon
            .register(service_info)
            .context("failed to register mDNS service")?;

        info!("mDNS advertising {fullname} on port {port}");
        Ok(Self { daemon, fullname })
    }
}

impl Drop for MdnsAdvertiser {
    fn drop(&mut self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}
