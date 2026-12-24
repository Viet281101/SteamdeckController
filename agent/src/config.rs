use anyhow::{Context, Result};
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentConfig {
    pub port: u16,
    pub device_name: String,
    pub pairing_pin: String,
    #[serde(default)]
    pub paired_clients: HashMap<String, String>, // token -> client_name
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            port: 39420,
            device_name: default_hostname(),
            pairing_pin: generate_pin(),
            paired_clients: HashMap::new(),
        }
    }
}

impl AgentConfig {
    pub fn config_path() -> PathBuf {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_else(|| PathBuf::from("/home/deck/.config"));
        base.join("deck-agent").join("config.toml")
    }

    pub fn load_or_create(path: &Path) -> Result<Self> {
        if path.exists() {
            let raw = fs::read_to_string(path)
                .with_context(|| format!("failed to read config at {}", path.display()))?;
            let cfg: Self = toml::from_str(&raw)
                .with_context(|| format!("failed to parse config at {}", path.display()))?;
            return Ok(cfg);
        }

        let cfg = Self::default();
        cfg.save(path)?;
        Ok(cfg)
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .with_context(|| format!("failed to create config dir {}", parent.display()))?;
        }
        let serialized = toml::to_string_pretty(self).context("failed to serialize config")?;
        fs::write(path, serialized)
            .with_context(|| format!("failed to write config to {}", path.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }

    pub fn register_client(&mut self, client_name: String, path: &Path) -> Result<String> {
        let token = generate_token();
        self.paired_clients.insert(token.clone(), client_name);
        self.save(path)?;
        Ok(token)
    }

    pub fn is_valid_token(&self, token: &str) -> bool {
        self.paired_clients.contains_key(token)
    }
}

fn generate_pin() -> String {
    let mut rng = rand::thread_rng();
    format!("{:06}", rng.gen_range(0..1_000_000))
}

fn generate_token() -> String {
    let mut rng = rand::thread_rng();
    let bytes: [u8; 24] = rng.gen();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn default_hostname() -> String {
    fs::read_to_string("/etc/hostname")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "steamdeck".to_string())
}
