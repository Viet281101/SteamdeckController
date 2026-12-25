use anyhow::{anyhow, Context, Result};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Lossless representation of Valve's text KeyValues (VDF / ACF) format.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TextVdfNode {
    Map(Vec<(String, TextVdfNode)>),
    Str(String),
}

impl TextVdfNode {
    pub fn as_map(&self) -> Option<&[(String, TextVdfNode)]> {
        match self {
            TextVdfNode::Map(entries) => Some(entries),
            TextVdfNode::Str(_) => None,
        }
    }

    pub fn as_map_mut(&mut self) -> Option<&mut Vec<(String, TextVdfNode)>> {
        match self {
            TextVdfNode::Map(entries) => Some(entries),
            TextVdfNode::Str(_) => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            TextVdfNode::Str(s) => Some(s),
            TextVdfNode::Map(_) => None,
        }
    }

    /// Case-insensitive lookup in a map node.
    pub fn get_ci(&self, key: &str) -> Option<&TextVdfNode> {
        self.as_map()?
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(key))
            .map(|(_, v)| v)
    }

    /// Case-insensitive string lookup in a map node.
    pub fn get_str_ci(&self, key: &str) -> Option<&str> {
        self.get_ci(key)?.as_str()
    }

    /// Gets or creates a child map (case-insensitive) inside a map node.
    pub fn get_or_insert_map_ci(&mut self, key: &str) -> Result<&mut TextVdfNode> {
        let entries = self
            .as_map_mut()
            .ok_or_else(|| anyhow!("expected VDF map node when accessing '{key}'"))?;
        if let Some(idx) = entries
            .iter()
            .position(|(k, _)| k.eq_ignore_ascii_case(key))
        {
            if !matches!(entries[idx].1, TextVdfNode::Map(_)) {
                entries[idx].1 = TextVdfNode::Map(Vec::new());
            }
            return Ok(&mut entries[idx].1);
        }
        entries.push((key.to_string(), TextVdfNode::Map(Vec::new())));
        let last = entries.len() - 1;
        Ok(&mut entries[last].1)
    }

    /// Sets or updates a string key (case-insensitive) inside a map node.
    pub fn set_str_ci(&mut self, key: &str, value: String) -> Result<()> {
        let entries = self
            .as_map_mut()
            .ok_or_else(|| anyhow!("expected VDF map node when setting '{key}'"))?;
        if let Some((_, existing)) = entries
            .iter_mut()
            .find(|(k, _)| k.eq_ignore_ascii_case(key))
        {
            *existing = TextVdfNode::Str(value);
        } else {
            entries.push((key.to_string(), TextVdfNode::Str(value)));
        }
        Ok(())
    }

    /// Removes a key (case-insensitive) from a map node.
    pub fn remove_ci(&mut self, key: &str) {
        if let Some(entries) = self.as_map_mut() {
            entries.retain(|(k, _)| !k.eq_ignore_ascii_case(key));
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Token {
    Str(String),
    LBrace,
    RBrace,
}

fn tokenize_vdf(input: &str) -> Result<Vec<Token>> {
    let mut tokens = Vec::new();
    let mut chars = input.chars().peekable();

    while let Some(&ch) = chars.peek() {
        if ch.is_whitespace() {
            chars.next();
            continue;
        }

        // Line comments: // ...
        if ch == '/' {
            chars.next();
            if chars.peek() == Some(&'/') {
                for c in chars.by_ref() {
                    if c == '\n' {
                        break;
                    }
                }
                continue;
            }
            return Err(anyhow!("unexpected '/' in text VDF"));
        }

        // Conditional tags like [$OSX] or [!$WIN32] — skip safely.
        if ch == '[' {
            for c in chars.by_ref() {
                if c == ']' {
                    break;
                }
            }
            continue;
        }

        if ch == '{' {
            chars.next();
            tokens.push(Token::LBrace);
            continue;
        }

        if ch == '}' {
            chars.next();
            tokens.push(Token::RBrace);
            continue;
        }

        if ch == '"' {
            chars.next(); // consume opening quote
            let mut value = String::new();
            let mut closed = false;
            while let Some(c) = chars.next() {
                if c == '\\' {
                    if let Some(esc) = chars.next() {
                        match esc {
                            'n' => value.push('\n'),
                            't' => value.push('\t'),
                            'r' => value.push('\r'),
                            '\\' => value.push('\\'),
                            '"' => value.push('"'),
                            other => {
                                // Preserve unknown escapes verbatim (e.g. Windows paths in VDF)
                                value.push('\\');
                                value.push(other);
                            }
                        }
                    } else {
                        value.push('\\');
                    }
                } else if c == '"' {
                    closed = true;
                    break;
                } else {
                    value.push(c);
                }
            }
            if !closed {
                return Err(anyhow!("unterminated quoted string in text VDF"));
            }
            tokens.push(Token::Str(value));
            continue;
        }

        // Unquoted token (rare, but valid in some Valve VDF files)
        let mut word = String::new();
        while let Some(&c) = chars.peek() {
            if c.is_whitespace() || c == '{' || c == '}' || c == '"' {
                break;
            }
            word.push(c);
            chars.next();
        }
        if !word.is_empty() {
            tokens.push(Token::Str(word));
        }
    }

    Ok(tokens)
}

/// Parses a Valve text VDF / ACF document into a root `TextVdfNode::Map`.
pub fn parse_text_vdf(input: &str) -> Result<TextVdfNode> {
    let trimmed = input.strip_prefix('\u{feff}').unwrap_or(input);
    let tokens = tokenize_vdf(trimmed)?;
    let mut pos = 0;
    let entries = parse_map_entries(&tokens, &mut pos, false)?;
    Ok(TextVdfNode::Map(entries))
}

fn parse_map_entries(
    tokens: &[Token],
    pos: &mut usize,
    expect_closing_brace: bool,
) -> Result<Vec<(String, TextVdfNode)>> {
    let mut entries = Vec::new();
    while *pos < tokens.len() {
        match &tokens[*pos] {
            Token::RBrace => {
                if expect_closing_brace {
                    *pos += 1;
                    return Ok(entries);
                }
                return Err(anyhow!("unexpected '}}' at top level of text VDF"));
            }
            Token::Str(key) => {
                let key = key.clone();
                *pos += 1;
                if *pos >= tokens.len() {
                    return Err(anyhow!("unexpected EOF after key '{key}' in text VDF"));
                }
                match &tokens[*pos] {
                    Token::LBrace => {
                        *pos += 1;
                        let child = parse_map_entries(tokens, pos, true)?;
                        entries.push((key, TextVdfNode::Map(child)));
                    }
                    Token::Str(val) => {
                        entries.push((key, TextVdfNode::Str(val.clone())));
                        *pos += 1;
                    }
                    Token::RBrace => {
                        return Err(anyhow!(
                            "unexpected '}}' while expecting value for key '{key}'"
                        ));
                    }
                }
            }
            Token::LBrace => {
                return Err(anyhow!("unexpected '{{' without preceding key in text VDF"));
            }
        }
    }

    if expect_closing_brace {
        return Err(anyhow!("unterminated '{{' block in text VDF"));
    }
    Ok(entries)
}

fn escape_vdf_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            other => out.push(other),
        }
    }
    out
}

/// Serializes a `TextVdfNode::Map` back into Valve text VDF format.
pub fn serialize_text_vdf(node: &TextVdfNode) -> Result<String> {
    let entries = node
        .as_map()
        .ok_or_else(|| anyhow!("top-level text VDF node must be a map"))?;
    let mut out = String::new();
    write_map_entries(entries, 0, &mut out);
    Ok(out)
}

fn write_map_entries(entries: &[(String, TextVdfNode)], depth: usize, out: &mut String) {
    let indent = "\t".repeat(depth);
    for (key, value) in entries {
        match value {
            TextVdfNode::Str(s) => {
                out.push_str(&indent);
                out.push('"');
                out.push_str(&escape_vdf_str(key));
                out.push_str("\"\t\t\"");
                out.push_str(&escape_vdf_str(s));
                out.push_str("\"\n");
            }
            TextVdfNode::Map(children) => {
                out.push_str(&indent);
                out.push('"');
                out.push_str(&escape_vdf_str(key));
                out.push_str("\"\n");
                out.push_str(&indent);
                out.push_str("{\n");
                write_map_entries(children, depth + 1, out);
                out.push_str(&indent);
                out.push_str("}\n");
            }
        }
    }
}

/// Reads `LaunchOptions` for `app_id` from a parsed `localconfig.vdf` tree.
pub fn get_launch_options(root: &TextVdfNode, app_id: &str) -> Option<String> {
    root.get_ci("UserLocalConfigStore")?
        .get_ci("Software")?
        .get_ci("Valve")?
        .get_ci("Steam")?
        .get_ci("apps")?
        .get_ci(app_id)?
        .get_str_ci("LaunchOptions")
        .map(str::to_string)
}

/// Updates (or clears if empty) `LaunchOptions` for `app_id` in `localconfig.vdf`,
/// creating a timestamped backup first and writing atomically.
pub fn update_localconfig_launch_options(
    vdf_path: &Path,
    backup_root: &Path,
    steam_id: &str,
    app_id: &str,
    launch_options: &str,
) -> Result<Option<PathBuf>> {
    if !vdf_path.exists() {
        return Ok(None);
    }

    let raw = fs::read_to_string(vdf_path)
        .with_context(|| format!("failed to read {}", vdf_path.display()))?;
    let mut root =
        parse_text_vdf(&raw).with_context(|| format!("failed to parse {}", vdf_path.display()))?;

    // Backup before modifying
    fs::create_dir_all(backup_root)
        .with_context(|| format!("failed to create backup dir {}", backup_root.display()))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup_path = backup_root.join(format!("localconfig-{steam_id}-{ts}.vdf"));
    fs::copy(vdf_path, &backup_path).with_context(|| {
        format!(
            "failed to backup {} to {}",
            vdf_path.display(),
            backup_path.display()
        )
    })?;

    let app_node = root
        .get_or_insert_map_ci("UserLocalConfigStore")?
        .get_or_insert_map_ci("Software")?
        .get_or_insert_map_ci("Valve")?
        .get_or_insert_map_ci("Steam")?
        .get_or_insert_map_ci("apps")?
        .get_or_insert_map_ci(app_id)?;

    let trimmed = launch_options.trim();
    if trimmed.is_empty() {
        app_node.remove_ci("LaunchOptions");
    } else {
        app_node.set_str_ci("LaunchOptions", trimmed.to_string())?;
    }

    let serialized = serialize_text_vdf(&root)?;
    let tmp_path = vdf_path.with_extension("vdf.tmp");
    fs::write(&tmp_path, serialized)
        .with_context(|| format!("failed to write {}", tmp_path.display()))?;
    fs::rename(&tmp_path, vdf_path)
        .with_context(|| format!("failed to replace {}", vdf_path.display()))?;

    Ok(Some(backup_path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_libraryfolders_and_appmanifest() {
        let lib_vdf = r#"
// Steam library folders
"libraryfolders"
{
	"0"
	{
		"path"		"/home/deck/.local/share/Steam"
		"label"		""
		"apps"
		{
			"1245620"		"68214312960"
		}
	}
	"1"
	{
		"path"		"/run/media/mmcblk0p1"
		"label"		"MicroSD"
	}
}
"#;
        let parsed = parse_text_vdf(lib_vdf).unwrap();
        let folders = parsed.get_ci("libraryfolders").unwrap().as_map().unwrap();
        assert_eq!(folders.len(), 2);
        assert_eq!(
            folders[0].1.get_str_ci("path"),
            Some("/home/deck/.local/share/Steam")
        );
        assert_eq!(folders[1].1.get_str_ci("label"), Some("MicroSD"));
    }

    #[test]
    fn round_trips_localconfig_launch_options_with_escaped_quotes() {
        let localconfig = r#""UserLocalConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"apps"
				{
					"1245620"
					{
						"LastPlayed"		"1700000000"
					}
				}
			}
		}
	}
}
"#;
        let dir = std::env::temp_dir().join(format!(
            "deck-agent-vdf-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let backup_dir = dir.join("backups");
        fs::create_dir_all(&dir).unwrap();
        let vdf_path = dir.join("localconfig.vdf");
        fs::write(&vdf_path, localconfig).unwrap();

        let opts = r#"WINEDLLOVERRIDES="dinput8=n,b" %command%"#;
        let backup =
            update_localconfig_launch_options(&vdf_path, &backup_dir, "12345", "1245620", opts)
                .unwrap()
                .unwrap();
        assert!(backup.exists());

        let updated_raw = fs::read_to_string(&vdf_path).unwrap();
        let updated = parse_text_vdf(&updated_raw).unwrap();
        assert_eq!(
            get_launch_options(&updated, "1245620").as_deref(),
            Some(opts)
        );
        // Existing sibling key must be preserved
        let last_played = updated
            .get_ci("UserLocalConfigStore")
            .unwrap()
            .get_ci("Software")
            .unwrap()
            .get_ci("Valve")
            .unwrap()
            .get_ci("Steam")
            .unwrap()
            .get_ci("apps")
            .unwrap()
            .get_ci("1245620")
            .unwrap()
            .get_str_ci("LastPlayed");
        assert_eq!(last_played, Some("1700000000"));

        // Clearing launch options removes the key cleanly
        update_localconfig_launch_options(&vdf_path, &backup_dir, "12345", "1245620", "   ")
            .unwrap();
        let cleared = parse_text_vdf(&fs::read_to_string(&vdf_path).unwrap()).unwrap();
        assert_eq!(get_launch_options(&cleared, "1245620"), None);

        let _ = fs::remove_dir_all(&dir);
    }
}
