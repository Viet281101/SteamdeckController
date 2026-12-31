use crate::core::protocol::{GamepadButton, MouseButton};
use anyhow::{Context, Result};
use evdev::{
    uinput::{VirtualDevice, VirtualDeviceBuilder},
    AbsInfo, AbsoluteAxisType, AttributeSet, BusType, EventType, InputEvent, InputId, Key,
    RelativeAxisType, UinputAbsSetup,
};
use std::collections::HashSet;
use tokio::sync::mpsc;
use tracing::{error, warn};

#[derive(Debug)]
pub enum InputCommand {
    KeyEvent {
        key: String,
        pressed: bool,
    },
    TextPaste {
        text: String,
    },
    MouseMove {
        dx: i32,
        dy: i32,
    },
    MouseButton {
        button: MouseButton,
        pressed: bool,
    },
    MouseScroll {
        dy: i32,
    },
    GamepadButton {
        button: GamepadButton,
        pressed: bool,
    },
    ReleaseAll,
}

#[derive(Clone)]
pub struct InputHandle {
    tx: mpsc::Sender<InputCommand>,
}

impl InputHandle {
    pub fn spawn() -> Result<Self> {
        let (tx, rx) = mpsc::channel(256);
        let worker = UinputWorker::new()?;
        std::thread::Builder::new()
            .name("uinput-worker".to_string())
            .spawn(move || worker.run(rx))
            .context("failed to spawn uinput worker thread")?;
        Ok(Self { tx })
    }

    pub async fn send(&self, cmd: InputCommand) {
        if let Err(err) = self.tx.send(cmd).await {
            error!("uinput channel closed: {err}");
        }
    }
}

struct UinputWorker {
    keyboard: VirtualDevice,
    mouse: VirtualDevice,
    gamepad: VirtualDevice,
    pressed_keys: HashSet<u16>,
    pressed_mouse: HashSet<u16>,
    pressed_gamepad: HashSet<u16>,
    pressed_triggers: HashSet<u16>,
}

impl UinputWorker {
    fn new() -> Result<Self> {
        let mut kb_keys = AttributeSet::<Key>::new();
        for code in 1..=248 {
            kb_keys.insert(Key::new(code));
        }
        let keyboard = VirtualDeviceBuilder::new()?
            .name("DeckController Virtual Keyboard")
            .input_id(InputId::new(BusType::BUS_USB, 0x1209, 0x0001, 0x0001))
            .with_keys(&kb_keys)?
            .build()
            .context("failed to create virtual keyboard (check /dev/uinput permissions)")?;

        let mut mouse_keys = AttributeSet::<Key>::new();
        mouse_keys.insert(Key::BTN_LEFT);
        mouse_keys.insert(Key::BTN_RIGHT);
        mouse_keys.insert(Key::BTN_MIDDLE);
        let mut rel_axes = AttributeSet::<RelativeAxisType>::new();
        rel_axes.insert(RelativeAxisType::REL_X);
        rel_axes.insert(RelativeAxisType::REL_Y);
        rel_axes.insert(RelativeAxisType::REL_WHEEL);
        let mouse = VirtualDeviceBuilder::new()?
            .name("DeckController Virtual Mouse")
            .input_id(InputId::new(BusType::BUS_USB, 0x1209, 0x0002, 0x0001))
            .with_keys(&mouse_keys)?
            .with_relative_axes(&rel_axes)?
            .build()
            .context("failed to create virtual mouse")?;

        let mut gp_keys = AttributeSet::<Key>::new();
        for k in [
            Key::BTN_SOUTH,
            Key::BTN_EAST,
            Key::BTN_NORTH,
            Key::BTN_WEST,
            Key::BTN_TL,
            Key::BTN_TR,
            Key::BTN_SELECT,
            Key::BTN_START,
            Key::BTN_MODE,
            Key::BTN_THUMBL,
            Key::BTN_THUMBR,
            Key::BTN_DPAD_UP,
            Key::BTN_DPAD_DOWN,
            Key::BTN_DPAD_LEFT,
            Key::BTN_DPAD_RIGHT,
        ] {
            gp_keys.insert(k);
        }
        let stick_info = AbsInfo::new(0, -32768, 32767, 16, 128, 0);
        let trigger_info = AbsInfo::new(0, 0, 255, 0, 0, 0);
        let gamepad = VirtualDeviceBuilder::new()?
            .name("DeckController Virtual Gamepad")
            // Xbox 360 Controller VID/PID + absolute axes so udev marks ID_INPUT_JOYSTICK=1 for gamescope/Steam
            .input_id(InputId::new(BusType::BUS_USB, 0x045e, 0x028e, 0x0110))
            .with_keys(&gp_keys)?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_X, stick_info))?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_Y, stick_info))?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RX, stick_info))?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RY, stick_info))?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_Z, trigger_info))?
            .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RZ, trigger_info))?
            .build()
            .context("failed to create virtual gamepad")?;

        Ok(Self {
            keyboard,
            mouse,
            gamepad,
            pressed_keys: HashSet::new(),
            pressed_mouse: HashSet::new(),
            pressed_gamepad: HashSet::new(),
            pressed_triggers: HashSet::new(),
        })
    }

    fn run(mut self, mut rx: mpsc::Receiver<InputCommand>) {
        while let Some(cmd) = rx.blocking_recv() {
            if let Err(err) = self.handle(cmd) {
                warn!("uinput emit error: {err}");
            }
        }
        let _ = self.release_all();
    }

    fn handle(&mut self, cmd: InputCommand) -> Result<()> {
        match cmd {
            InputCommand::KeyEvent { key, pressed } => {
                if let Some(k) = parse_key_name(&key) {
                    emit_key(&mut self.keyboard, &mut self.pressed_keys, k, pressed)?;
                } else {
                    warn!("unknown key name: {key}");
                }
            }
            InputCommand::TextPaste { text } => {
                for ch in text.chars() {
                    if let Some((k, shift)) = char_to_key(ch) {
                        if shift {
                            emit_key(
                                &mut self.keyboard,
                                &mut self.pressed_keys,
                                Key::KEY_LEFTSHIFT,
                                true,
                            )?;
                        }
                        emit_key(&mut self.keyboard, &mut self.pressed_keys, k, true)?;
                        emit_key(&mut self.keyboard, &mut self.pressed_keys, k, false)?;
                        if shift {
                            emit_key(
                                &mut self.keyboard,
                                &mut self.pressed_keys,
                                Key::KEY_LEFTSHIFT,
                                false,
                            )?;
                        }
                    }
                }
            }
            InputCommand::MouseMove { dx, dy } => {
                let events = [
                    InputEvent::new(EventType::RELATIVE, RelativeAxisType::REL_X.0, dx),
                    InputEvent::new(EventType::RELATIVE, RelativeAxisType::REL_Y.0, dy),
                ];
                self.mouse.emit(&events)?;
            }
            InputCommand::MouseButton { button, pressed } => {
                let k = match button {
                    MouseButton::Left => Key::BTN_LEFT,
                    MouseButton::Right => Key::BTN_RIGHT,
                    MouseButton::Middle => Key::BTN_MIDDLE,
                };
                emit_key(&mut self.mouse, &mut self.pressed_mouse, k, pressed)?;
            }
            InputCommand::MouseScroll { dy } => {
                let events = [InputEvent::new(
                    EventType::RELATIVE,
                    RelativeAxisType::REL_WHEEL.0,
                    dy,
                )];
                self.mouse.emit(&events)?;
            }
            InputCommand::GamepadButton { button, pressed } => match button {
                // In SteamOS gamescope (wlserver_open_steam_menu), Ctrl+2 directly toggles
                // the Quick Access Menu (...) without touching BTN_SOUTH (A / Select).
                GamepadButton::Qam => {
                    if pressed {
                        emit_key(
                            &mut self.keyboard,
                            &mut self.pressed_keys,
                            Key::KEY_LEFTCTRL,
                            true,
                        )?;
                        emit_key(&mut self.keyboard, &mut self.pressed_keys, Key::KEY_2, true)?;
                        std::thread::sleep(std::time::Duration::from_millis(20));
                        emit_key(
                            &mut self.keyboard,
                            &mut self.pressed_keys,
                            Key::KEY_2,
                            false,
                        )?;
                        emit_key(
                            &mut self.keyboard,
                            &mut self.pressed_keys,
                            Key::KEY_LEFTCTRL,
                            false,
                        )?;
                    }
                }
                GamepadButton::Lt => {
                    emit_trigger(
                        &mut self.gamepad,
                        &mut self.pressed_triggers,
                        AbsoluteAxisType::ABS_Z,
                        pressed,
                    )?;
                }
                GamepadButton::Rt => {
                    emit_trigger(
                        &mut self.gamepad,
                        &mut self.pressed_triggers,
                        AbsoluteAxisType::ABS_RZ,
                        pressed,
                    )?;
                }
                _ => {
                    let k = map_gamepad_button(button);
                    emit_key(&mut self.gamepad, &mut self.pressed_gamepad, k, pressed)?;
                }
            },
            InputCommand::ReleaseAll => {
                self.release_all()?;
            }
        }
        Ok(())
    }

    fn release_all(&mut self) -> Result<()> {
        for code in self.pressed_keys.drain().collect::<Vec<_>>() {
            self.keyboard
                .emit(&[InputEvent::new(EventType::KEY, code, 0)])?;
        }
        for code in self.pressed_mouse.drain().collect::<Vec<_>>() {
            self.mouse
                .emit(&[InputEvent::new(EventType::KEY, code, 0)])?;
        }
        for code in self.pressed_gamepad.drain().collect::<Vec<_>>() {
            self.gamepad
                .emit(&[InputEvent::new(EventType::KEY, code, 0)])?;
        }
        for code in self.pressed_triggers.drain().collect::<Vec<_>>() {
            self.gamepad
                .emit(&[InputEvent::new(EventType::ABSOLUTE, code, 0)])?;
        }
        Ok(())
    }
}

fn emit_trigger(
    dev: &mut VirtualDevice,
    pressed_set: &mut HashSet<u16>,
    axis: AbsoluteAxisType,
    pressed: bool,
) -> Result<()> {
    let val = if pressed { 255 } else { 0 };
    if pressed {
        pressed_set.insert(axis.0);
    } else {
        pressed_set.remove(&axis.0);
    }
    dev.emit(&[InputEvent::new(EventType::ABSOLUTE, axis.0, val)])?;
    Ok(())
}

fn emit_key(
    dev: &mut VirtualDevice,
    pressed_set: &mut HashSet<u16>,
    key: Key,
    pressed: bool,
) -> Result<()> {
    let val = if pressed { 1 } else { 0 };
    if pressed {
        pressed_set.insert(key.code());
    } else {
        pressed_set.remove(&key.code());
    }
    dev.emit(&[InputEvent::new(EventType::KEY, key.code(), val)])?;
    Ok(())
}

fn map_gamepad_button(btn: GamepadButton) -> Key {
    match btn {
        GamepadButton::Steam | GamepadButton::Qam => Key::BTN_MODE,
        GamepadButton::DpadUp => Key::BTN_DPAD_UP,
        GamepadButton::DpadDown => Key::BTN_DPAD_DOWN,
        GamepadButton::DpadLeft => Key::BTN_DPAD_LEFT,
        GamepadButton::DpadRight => Key::BTN_DPAD_RIGHT,
        GamepadButton::A => Key::BTN_SOUTH,
        GamepadButton::B => Key::BTN_EAST,
        GamepadButton::X => Key::BTN_WEST,
        GamepadButton::Y => Key::BTN_NORTH,
        GamepadButton::Lb => Key::BTN_TL,
        GamepadButton::Rb => Key::BTN_TR,
        GamepadButton::Lt => Key::BTN_TL2,
        GamepadButton::Rt => Key::BTN_TR2,
        GamepadButton::Start => Key::BTN_START,
        GamepadButton::Select => Key::BTN_SELECT,
    }
}

fn parse_key_name(name: &str) -> Option<Key> {
    match name {
        "KEY_ESC" | "Escape" => Some(Key::KEY_ESC),
        "KEY_ENTER" | "Enter" | "NumpadEnter" => Some(Key::KEY_ENTER),
        "KEY_BACKSPACE" | "Backspace" => Some(Key::KEY_BACKSPACE),
        "KEY_TAB" | "Tab" => Some(Key::KEY_TAB),
        "KEY_SPACE" | "Space" | " " => Some(Key::KEY_SPACE),
        "KEY_CAPSLOCK" | "CapsLock" => Some(Key::KEY_CAPSLOCK),
        "KEY_LEFTSHIFT" | "ShiftLeft" | "Shift" => Some(Key::KEY_LEFTSHIFT),
        "KEY_RIGHTSHIFT" | "ShiftRight" => Some(Key::KEY_RIGHTSHIFT),
        "KEY_LEFTCTRL" | "ControlLeft" | "Control" => Some(Key::KEY_LEFTCTRL),
        "KEY_RIGHTCTRL" | "ControlRight" => Some(Key::KEY_RIGHTCTRL),
        "KEY_LEFTALT" | "AltLeft" | "Alt" => Some(Key::KEY_LEFTALT),
        "KEY_RIGHTALT" | "AltRight" => Some(Key::KEY_RIGHTALT),
        "KEY_LEFTMETA" | "MetaLeft" | "OSLeft" | "Meta" => Some(Key::KEY_LEFTMETA),
        "KEY_RIGHTMETA" | "MetaRight" | "OSRight" => Some(Key::KEY_RIGHTMETA),
        "KEY_UP" | "ArrowUp" => Some(Key::KEY_UP),
        "KEY_DOWN" | "ArrowDown" => Some(Key::KEY_DOWN),
        "KEY_LEFT" | "ArrowLeft" => Some(Key::KEY_LEFT),
        "KEY_RIGHT" | "ArrowRight" => Some(Key::KEY_RIGHT),
        "KEY_DELETE" | "Delete" => Some(Key::KEY_DELETE),
        "KEY_INSERT" | "Insert" => Some(Key::KEY_INSERT),
        "KEY_HOME" | "Home" => Some(Key::KEY_HOME),
        "KEY_END" | "End" => Some(Key::KEY_END),
        "KEY_PAGEUP" | "PageUp" => Some(Key::KEY_PAGEUP),
        "KEY_PAGEDOWN" | "PageDown" => Some(Key::KEY_PAGEDOWN),
        "KEY_MINUS" | "Minus" => Some(Key::KEY_MINUS),
        "KEY_EQUAL" | "Equal" => Some(Key::KEY_EQUAL),
        "KEY_LEFTBRACE" | "BracketLeft" => Some(Key::KEY_LEFTBRACE),
        "KEY_RIGHTBRACE" | "BracketRight" => Some(Key::KEY_RIGHTBRACE),
        "KEY_BACKSLASH" | "Backslash" => Some(Key::KEY_BACKSLASH),
        "KEY_SEMICOLON" | "Semicolon" => Some(Key::KEY_SEMICOLON),
        "KEY_APOSTROPHE" | "Quote" => Some(Key::KEY_APOSTROPHE),
        "KEY_GRAVE" | "Backquote" => Some(Key::KEY_GRAVE),
        "KEY_COMMA" | "Comma" => Some(Key::KEY_COMMA),
        "KEY_DOT" | "Period" => Some(Key::KEY_DOT),
        "KEY_SLASH" | "Slash" => Some(Key::KEY_SLASH),
        "KEY_F1" | "F1" => Some(Key::KEY_F1),
        "KEY_F2" | "F2" => Some(Key::KEY_F2),
        "KEY_F3" | "F3" => Some(Key::KEY_F3),
        "KEY_F4" | "F4" => Some(Key::KEY_F4),
        "KEY_F5" | "F5" => Some(Key::KEY_F5),
        "KEY_F6" | "F6" => Some(Key::KEY_F6),
        "KEY_F7" | "F7" => Some(Key::KEY_F7),
        "KEY_F8" | "F8" => Some(Key::KEY_F8),
        "KEY_F9" | "F9" => Some(Key::KEY_F9),
        "KEY_F10" | "F10" => Some(Key::KEY_F10),
        "KEY_F11" | "F11" => Some(Key::KEY_F11),
        "KEY_F12" | "F12" => Some(Key::KEY_F12),
        _ => {
            // Browser KeyboardEvent.code formats: "KeyA".."KeyZ", "Digit0".."Digit9"
            if let Some(rest) = name.strip_prefix("Key") {
                if rest.len() == 1 {
                    let ch = rest.chars().next()?;
                    if ch.is_ascii_alphabetic() {
                        return char_to_key(ch.to_ascii_lowercase()).map(|(k, _)| k);
                    }
                }
            }
            if let Some(rest) = name.strip_prefix("Digit") {
                if rest.len() == 1 {
                    let ch = rest.chars().next()?;
                    if ch.is_ascii_digit() {
                        return char_to_key(ch).map(|(k, _)| k);
                    }
                }
            }
            if let Some(rest) = name.strip_prefix("KEY_") {
                if rest.len() == 1 {
                    let ch = rest.chars().next()?;
                    return char_to_key(ch.to_ascii_lowercase()).map(|(k, _)| k);
                }
            }
            if name.len() == 1 {
                return name.chars().next().and_then(char_to_key).map(|(k, _)| k);
            }
            None
        }
    }
}

fn char_to_key(ch: char) -> Option<(Key, bool)> {
    let pair = match ch {
        'a' => (Key::KEY_A, false),
        'b' => (Key::KEY_B, false),
        'c' => (Key::KEY_C, false),
        'd' => (Key::KEY_D, false),
        'e' => (Key::KEY_E, false),
        'f' => (Key::KEY_F, false),
        'g' => (Key::KEY_G, false),
        'h' => (Key::KEY_H, false),
        'i' => (Key::KEY_I, false),
        'j' => (Key::KEY_J, false),
        'k' => (Key::KEY_K, false),
        'l' => (Key::KEY_L, false),
        'm' => (Key::KEY_M, false),
        'n' => (Key::KEY_N, false),
        'o' => (Key::KEY_O, false),
        'p' => (Key::KEY_P, false),
        'q' => (Key::KEY_Q, false),
        'r' => (Key::KEY_R, false),
        's' => (Key::KEY_S, false),
        't' => (Key::KEY_T, false),
        'u' => (Key::KEY_U, false),
        'v' => (Key::KEY_V, false),
        'w' => (Key::KEY_W, false),
        'x' => (Key::KEY_X, false),
        'y' => (Key::KEY_Y, false),
        'z' => (Key::KEY_Z, false),
        'A'..='Z' => {
            let (k, _) = char_to_key(ch.to_ascii_lowercase())?;
            (k, true)
        }
        '1' => (Key::KEY_1, false),
        '2' => (Key::KEY_2, false),
        '3' => (Key::KEY_3, false),
        '4' => (Key::KEY_4, false),
        '5' => (Key::KEY_5, false),
        '6' => (Key::KEY_6, false),
        '7' => (Key::KEY_7, false),
        '8' => (Key::KEY_8, false),
        '9' => (Key::KEY_9, false),
        '0' => (Key::KEY_0, false),
        '!' => (Key::KEY_1, true),
        '@' => (Key::KEY_2, true),
        '#' => (Key::KEY_3, true),
        '$' => (Key::KEY_4, true),
        '%' => (Key::KEY_5, true),
        '^' => (Key::KEY_6, true),
        '&' => (Key::KEY_7, true),
        '*' => (Key::KEY_8, true),
        '(' => (Key::KEY_9, true),
        ')' => (Key::KEY_0, true),
        ' ' => (Key::KEY_SPACE, false),
        '\n' => (Key::KEY_ENTER, false),
        '\t' => (Key::KEY_TAB, false),
        '-' => (Key::KEY_MINUS, false),
        '_' => (Key::KEY_MINUS, true),
        '=' => (Key::KEY_EQUAL, false),
        '+' => (Key::KEY_EQUAL, true),
        '[' => (Key::KEY_LEFTBRACE, false),
        '{' => (Key::KEY_LEFTBRACE, true),
        ']' => (Key::KEY_RIGHTBRACE, false),
        '}' => (Key::KEY_RIGHTBRACE, true),
        '\\' => (Key::KEY_BACKSLASH, false),
        '|' => (Key::KEY_BACKSLASH, true),
        ';' => (Key::KEY_SEMICOLON, false),
        ':' => (Key::KEY_SEMICOLON, true),
        '\'' => (Key::KEY_APOSTROPHE, false),
        '"' => (Key::KEY_APOSTROPHE, true),
        ',' => (Key::KEY_COMMA, false),
        '<' => (Key::KEY_COMMA, true),
        '.' => (Key::KEY_DOT, false),
        '>' => (Key::KEY_DOT, true),
        '/' => (Key::KEY_SLASH, false),
        '?' => (Key::KEY_SLASH, true),
        '`' => (Key::KEY_GRAVE, false),
        '~' => (Key::KEY_GRAVE, true),
        _ => return None,
    };
    Some(pair)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_browser_and_evdev_key_codes() {
        assert_eq!(parse_key_name("KeyC"), Some(Key::KEY_C));
        assert_eq!(parse_key_name("KeyZ"), Some(Key::KEY_Z));
        assert_eq!(parse_key_name("Digit0"), Some(Key::KEY_0));
        assert_eq!(parse_key_name("Digit9"), Some(Key::KEY_9));
        assert_eq!(parse_key_name("KEY_A"), Some(Key::KEY_A));
        assert_eq!(parse_key_name("ControlRight"), Some(Key::KEY_RIGHTCTRL));
        assert_eq!(parse_key_name("AltRight"), Some(Key::KEY_RIGHTALT));
        assert_eq!(parse_key_name("MetaLeft"), Some(Key::KEY_LEFTMETA));
        assert_eq!(parse_key_name("Delete"), Some(Key::KEY_DELETE));
        assert_eq!(parse_key_name("F12"), Some(Key::KEY_F12));
        assert_eq!(parse_key_name("Space"), Some(Key::KEY_SPACE));
        assert_eq!(parse_key_name("BracketLeft"), Some(Key::KEY_LEFTBRACE));
        assert_eq!(parse_key_name("UnknownKey"), None);
    }

    #[test]
    fn maps_ascii_chars_with_shift() {
        assert_eq!(char_to_key('a'), Some((Key::KEY_A, false)));
        assert_eq!(char_to_key('A'), Some((Key::KEY_A, true)));
        assert_eq!(char_to_key('@'), Some((Key::KEY_2, true)));
        assert_eq!(char_to_key('\n'), Some((Key::KEY_ENTER, false)));
        assert_eq!(char_to_key('ă'), None);
    }
}
