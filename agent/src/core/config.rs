use anyhow::{Context, Result};
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairedClientInfo {
    pub id: String,
    pub name: String,
    pub paired_at: u64,
    pub last_seen_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_ip: Option<String>,
}

/// Backward-compatible config entry: legacy `token = "client_name"` strings
/// deserialize cleanly and upgrade to `Detailed` on the next save.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PairedClientEntry {
    Legacy(String),
    Detailed(PairedClientInfo),
}

impl PairedClientEntry {
    pub fn into_detailed(self) -> PairedClientInfo {
        match self {
            Self::Legacy(name) => {
                let now = now_unix_secs();
                PairedClientInfo {
                    id: generate_client_id(),
                    name,
                    paired_at: now,
                    last_seen_at: now,
                    last_ip: None,
                }
            }
            Self::Detailed(info) => info,
        }
    }

    pub fn as_detailed(&self) -> Option<&PairedClientInfo> {
        match self {
            Self::Detailed(info) => Some(info),
            Self::Legacy(_) => None,
        }
    }

    pub fn as_detailed_mut(&mut self) -> &mut PairedClientInfo {
        if matches!(self, Self::Legacy(_)) {
            let upgraded = self.clone().into_detailed();
            *self = Self::Detailed(upgraded);
        }
        match self {
            Self::Detailed(info) => info,
            Self::Legacy(_) => unreachable!(),
        }
    }
}

/// Public client metadata returned by `/api/security/clients` (never includes raw tokens).
#[derive(Debug, Clone, Serialize)]
pub struct PublicPairedClient {
    pub id: String,
    pub name: String,
    pub paired_at: u64,
    pub last_seen_at: u64,
    pub last_ip: Option<String>,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentConfig {
    pub port: u16,
    pub device_name: String,
    pub pairing_pin: String,
    #[serde(default)]
    pub pairing_locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub virustotal_api_key: Option<String>,
    #[serde(default)]
    pub paired_clients: HashMap<String, PairedClientEntry>, // token -> client info
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            port: 39420,
            device_name: default_hostname(),
            pairing_pin: generate_pin(),
            pairing_locked: false,
            virustotal_api_key: None,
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
            let mut cfg: Self = toml::from_str(&raw)
                .with_context(|| format!("failed to parse config at {}", path.display()))?;
            if cfg.normalize_entries() {
                let _ = cfg.save(path);
            }
            return Ok(cfg);
        }

        let cfg = Self::default();
        cfg.save(path)?;
        Ok(cfg)
    }

    /// Upgrade any legacy string entries into `Detailed` records in memory.
    /// Returns `true` if at least one entry was migrated.
    fn normalize_entries(&mut self) -> bool {
        let mut migrated = false;
        for entry in self.paired_clients.values_mut() {
            if matches!(entry, PairedClientEntry::Legacy(_)) {
                migrated = true;
            }
            let _ = entry.as_detailed_mut();
        }
        migrated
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

    pub fn verify_pin(&self, candidate: &str) -> bool {
        constant_time_eq(self.pairing_pin.as_bytes(), candidate.as_bytes())
    }

    pub fn is_valid_token(&self, token: &str) -> bool {
        let mut matched = false;
        for stored in self.paired_clients.keys() {
            if constant_time_eq(stored.as_bytes(), token.as_bytes()) {
                matched = true;
            }
        }
        matched
    }

    pub fn register_client(
        &mut self,
        client_name: String,
        last_ip: Option<String>,
        path: &Path,
    ) -> Result<String> {
        let token = generate_token();
        let now = now_unix_secs();
        let trimmed = client_name.trim();
        let name = if trimmed.is_empty() {
            "Desktop-Client".to_string()
        } else {
            trimmed.chars().take(64).collect()
        };
        let record = PairedClientInfo {
            id: generate_client_id(),
            name,
            paired_at: now,
            last_seen_at: now,
            last_ip,
        };
        self.paired_clients
            .insert(token.clone(), PairedClientEntry::Detailed(record));
        self.save(path)?;
        Ok(token)
    }

    pub fn touch_client(&mut self, token: &str, last_ip: Option<String>) {
        if let Some(entry) = self.paired_clients.get_mut(token) {
            let info = entry.as_detailed_mut();
            info.last_seen_at = now_unix_secs();
            if last_ip.is_some() {
                info.last_ip = last_ip;
            }
        }
    }

    pub fn list_clients(&self, current_token: Option<&str>) -> Vec<PublicPairedClient> {
        let mut list: Vec<PublicPairedClient> = self
            .paired_clients
            .iter()
            .filter_map(|(token, entry)| {
                let info = entry.as_detailed()?;
                let is_current = current_token
                    .map(|cur| constant_time_eq(token.as_bytes(), cur.as_bytes()))
                    .unwrap_or(false);
                Some(PublicPairedClient {
                    id: info.id.clone(),
                    name: info.name.clone(),
                    paired_at: info.paired_at,
                    last_seen_at: info.last_seen_at,
                    last_ip: info.last_ip.clone(),
                    is_current,
                })
            })
            .collect();
        list.sort_by(|a, b| {
            b.is_current
                .cmp(&a.is_current)
                .then_with(|| b.last_seen_at.cmp(&a.last_seen_at))
        });
        list
    }

    pub fn revoke_client_by_id(&mut self, client_id: &str, path: &Path) -> Result<Option<String>> {
        let target_token = self.paired_clients.iter().find_map(|(token, entry)| {
            entry
                .as_detailed()
                .filter(|info| info.id == client_id)
                .map(|_| token.clone())
        });

        let Some(token) = target_token else {
            return Ok(None);
        };

        self.paired_clients.remove(&token);
        self.save(path)?;
        Ok(Some(token))
    }

    /// Revokes all paired clients except the caller's `current_token`.
    /// Returns a list of `(revoked_token, client_name)` pairs.
    pub fn revoke_other_clients(
        &mut self,
        current_token: &str,
        path: &Path,
    ) -> Result<Vec<(String, String)>> {
        let to_remove: Vec<(String, String)> = self
            .paired_clients
            .iter()
            .filter(|(token, _)| !constant_time_eq(token.as_bytes(), current_token.as_bytes()))
            .map(|(token, entry)| {
                let name = match entry {
                    PairedClientEntry::Detailed(info) => info.name.clone(),
                    PairedClientEntry::Legacy(name) => name.clone(),
                };
                (token.clone(), name)
            })
            .collect();

        if to_remove.is_empty() {
            return Ok(Vec::new());
        }

        for (token, _) in &to_remove {
            self.paired_clients.remove(token);
        }
        self.save(path)?;
        Ok(to_remove)
    }

    pub fn set_pairing_locked(&mut self, locked: bool, path: &Path) -> Result<bool> {
        self.pairing_locked = locked;
        self.save(path)?;
        Ok(self.pairing_locked)
    }

    pub fn set_virustotal_api_key(&mut self, api_key: Option<String>, path: &Path) -> Result<bool> {
        self.virustotal_api_key = api_key
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty());
        self.save(path)?;
        Ok(self.virustotal_api_key.is_some())
    }

    pub fn rotate_pin(&mut self, path: &Path) -> Result<String> {
        let new_pin = generate_pin();
        self.pairing_pin = new_pin.clone();
        self.save(path)?;
        Ok(new_pin)
    }

    pub fn set_pin(&mut self, pin: &str, path: &Path) -> Result<String> {
        let trimmed = pin.trim();
        if trimmed.len() != 6 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
            anyhow::bail!("pairing PIN must be exactly 6 digits");
        }
        self.pairing_pin = trimmed.to_string();
        self.save(path)?;
        Ok(self.pairing_pin.clone())
    }
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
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

fn generate_client_id() -> String {
    let mut rng = rand::thread_rng();
    let bytes: [u8; 6] = rng.gen();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn default_hostname() -> String {
    fs::read_to_string("/etc/hostname")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "steamdeck".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constant_time_eq_works() {
        assert!(constant_time_eq(b"123456", b"123456"));
        assert!(!constant_time_eq(b"123456", b"123457"));
        assert!(!constant_time_eq(b"123456", b"12345"));
    }

    #[test]
    fn loads_legacy_paired_clients_and_upgrades() {
        let tmp =
            std::env::temp_dir().join(format!("deck-agent-cfg-test-{}.toml", generate_client_id()));
        let legacy_toml = r#"
port = 39420
device_name = "steamdeck"
pairing_pin = "654321"

[paired_clients]
"abcdef123456" = "Ubuntu-Laptop"
"#;
        fs::write(&tmp, legacy_toml).unwrap();

        let mut cfg = AgentConfig::load_or_create(&tmp).unwrap();
        assert!(cfg.verify_pin("654321"));
        assert!(cfg.is_valid_token("abcdef123456"));

        let clients = cfg.list_clients(Some("abcdef123456"));
        assert_eq!(clients.len(), 1);
        assert_eq!(clients[0].name, "Ubuntu-Laptop");
        assert!(clients[0].is_current);

        // Save in upgraded format and reload cleanly
        cfg.save(&tmp).unwrap();
        let reloaded = AgentConfig::load_or_create(&tmp).unwrap();
        assert!(reloaded.is_valid_token("abcdef123456"));
        assert_eq!(reloaded.list_clients(None)[0].name, "Ubuntu-Laptop");

        // Revoke by id
        let client_id = clients[0].id.clone();
        let revoked = cfg.revoke_client_by_id(&client_id, &tmp).unwrap();
        assert_eq!(revoked.as_deref(), Some("abcdef123456"));
        assert!(!cfg.is_valid_token("abcdef123456"));

        // Custom PIN validation
        assert!(cfg.set_pin("12345", &tmp).is_err());
        assert!(cfg.set_pin("12345a", &tmp).is_err());
        assert_eq!(cfg.set_pin("888888", &tmp).unwrap(), "888888");
        assert!(cfg.verify_pin("888888"));

        // Pairing lock & revoke-other-clients
        assert!(!cfg.pairing_locked);
        assert!(cfg.set_pairing_locked(true, &tmp).unwrap());
        let reloaded_lock = AgentConfig::load_or_create(&tmp).unwrap();
        assert!(reloaded_lock.pairing_locked);

        let tok_a = cfg
            .register_client("Laptop-A".into(), Some("192.168.1.10".into()), &tmp)
            .unwrap();
        let tok_b = cfg
            .register_client("Phone-B".into(), Some("192.168.1.11".into()), &tmp)
            .unwrap();
        let removed = cfg.revoke_other_clients(&tok_a, &tmp).unwrap();
        assert_eq!(removed.len(), 1);
        assert_eq!(removed[0].0, tok_b);
        assert!(cfg.is_valid_token(&tok_a));
        assert!(!cfg.is_valid_token(&tok_b));

        let _ = fs::remove_file(&tmp);
    }
}
