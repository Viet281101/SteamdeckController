import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ClipboardPaste,
  Gamepad2,
  Hand,
  Keyboard,
  Mouse,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { readTextFromClipboard } from "@/lib/platform";
import { ClientMessage, GamepadButton, MouseButton } from "@/lib/protocol";

interface RemoteInputViewProps {
  connected: boolean;
  send: (msg: ClientMessage) => void;
}

type MouseControlMode = "touchpad" | "pointer_lock";

const STORAGE_SENSITIVITY_KEY = "deckcontrol.mouseSensitivity";

function detectTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(pointer: coarse)").matches ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0
  );
}

interface DeckButtonProps {
  btn: GamepadButton;
  label: React.ReactNode;
  connected: boolean;
  onTrigger: (button: GamepadButton, pressed: boolean) => void;
  className?: string;
}

function DeckButton({
  btn,
  label,
  connected,
  onTrigger,
  className = "",
}: DeckButtonProps) {
  const pressedRef = useRef(false);

  const press = () => {
    if (!connected || pressedRef.current) return;
    pressedRef.current = true;
    onTrigger(btn, true);
  };

  const release = () => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    onTrigger(btn, false);
  };

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={!connected}
      className={className}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      {label}
    </Button>
  );
}

export function RemoteInputView({ connected, send }: RemoteInputViewProps) {
  const [isTouchDevice] = useState<boolean>(() => detectTouchDevice());
  const [mouseMode, setMouseMode] = useState<MouseControlMode>(() =>
    detectTouchDevice() ? "touchpad" : "pointer_lock",
  );
  const [pasteText, setPasteText] = useState("");
  const [mobileLiveText, setMobileLiveText] = useState("");
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [mouseLocked, setMouseLocked] = useState(false);
  const [touchActive, setTouchActive] = useState(false);
  const [sensitivity, setSensitivity] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_SENSITIVITY_KEY));
    return Number.isFinite(saved) && saved >= 1 && saved <= 6 ? saved : 2.5;
  });
  const lockAreaRef = useRef<HTMLDivElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const pointerRemRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const touchStateRef = useRef<{
    fingers: number;
    lastX: number;
    lastY: number;
    startTime: number;
    totalDist: number;
    scrollRem: number;
  }>({
    fingers: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    totalDist: 0,
    scrollRem: 0,
  });

  useEffect(() => {
    const handleLockChange = () => {
      const locked =
        lockAreaRef.current !== null &&
        document.pointerLockElement === lockAreaRef.current;
      setMouseLocked(locked);
      if (!locked) {
        pointerRemRef.current = { x: 0, y: 0 };
        send({ type: "mouse_button", button: "left", pressed: false });
        send({ type: "mouse_button", button: "right", pressed: false });
        send({ type: "mouse_button", button: "middle", pressed: false });
      }
    };

    document.addEventListener("pointerlockchange", handleLockChange);
    return () => {
      document.removeEventListener("pointerlockchange", handleLockChange);
    };
  }, [send]);

  useEffect(() => {
    if (!connected && document.pointerLockElement === lockAreaRef.current) {
      document.exitPointerLock();
    }
  }, [connected]);

  useEffect(() => {
    const handleWindowBlur = () => {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
        send({ type: "release_all" });
      }
      setKeyboardActive(false);
    };
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [send]);

  const releaseHeldKeys = () => {
    if (pressedKeysRef.current.size > 0) {
      pressedKeysRef.current.clear();
      send({ type: "release_all" });
    }
  };

  const startMouseControl = () => {
    if (!connected || !lockAreaRef.current) return;
    lockAreaRef.current.requestPointerLock();
  };

  const mapMouseButton = (btn: number): MouseButton | null => {
    if (btn === 0) return "left";
    if (btn === 1) return "middle";
    if (btn === 2) return "right";
    return null;
  };

  const handlePasteAndSend = () => {
    if (!pasteText || !connected) return;
    send({ type: "text_paste", text: pasteText });
    setPasteText("");
    setClipboardNotice(null);
  };

  const handlePasteFromClipboard = async () => {
    if (!connected) return;
    setClipboardNotice(null);
    const result = await readTextFromClipboard();
    if (result.ok) {
      if (result.text) {
        send({ type: "text_paste", text: result.text });
      } else {
        setClipboardNotice("Clipboard is empty.");
      }
      return;
    }
    if (result.reason === "insecure_context") {
      setClipboardNotice(
        "Direct clipboard read requires the Tauri desktop app or HTTPS — paste into the text box below and press Send.",
      );
    } else {
      setClipboardNotice(
        "Clipboard access blocked — paste into the box instead.",
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!keyboardActive || !connected) return;
    e.preventDefault();
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      send({ type: "text_paste", text: e.key });
      return;
    }
    const keyName = e.code || e.key;
    pressedKeysRef.current.add(keyName);
    send({ type: "key_event", key: keyName, pressed: true });
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!keyboardActive || !connected) return;
    e.preventDefault();
    const keyName = e.code || e.key;
    if (pressedKeysRef.current.has(keyName)) {
      pressedKeysRef.current.delete(keyName);
      send({ type: "key_event", key: keyName, pressed: false });
    }
  };

  const triggerGamepad = (button: GamepadButton, pressed: boolean) => {
    if (!connected) return;
    send({ type: "gamepad_button", button, pressed });
  };

  const triggerSteamKeyboard = () => {
    if (!connected) return;
    send({ type: "gamepad_button", button: "STEAM", pressed: true });
    window.setTimeout(() => {
      send({ type: "gamepad_button", button: "X", pressed: true });
      window.setTimeout(() => {
        send({ type: "gamepad_button", button: "X", pressed: false });
        send({ type: "gamepad_button", button: "STEAM", pressed: false });
      }, 60);
    }, 30);
  };

  const clickMouseButton = (button: MouseButton) => {
    if (!connected) return;
    send({ type: "mouse_button", button, pressed: true });
    window.setTimeout(() => {
      send({ type: "mouse_button", button, pressed: false });
    }, 30);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!connected) return;
    setTouchActive(true);
    const touches = e.touches;
    if (touches.length === 1) {
      touchStateRef.current = {
        fingers: 1,
        lastX: touches[0].clientX,
        lastY: touches[0].clientY,
        startTime: Date.now(),
        totalDist: 0,
        scrollRem: 0,
      };
    } else if (touches.length >= 2) {
      const midX = (touches[0].clientX + touches[1].clientX) / 2;
      const midY = (touches[0].clientY + touches[1].clientY) / 2;
      touchStateRef.current = {
        fingers: 2,
        lastX: midX,
        lastY: midY,
        startTime: Date.now(),
        totalDist: 0,
        scrollRem: 0,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!connected) return;
    const st = touchStateRef.current;
    const touches = e.touches;

    if (touches.length === 1 && st.fingers === 1) {
      const rawDx = (touches[0].clientX - st.lastX) * sensitivity;
      const rawDy = (touches[0].clientY - st.lastY) * sensitivity;
      st.totalDist += Math.hypot(
        touches[0].clientX - st.lastX,
        touches[0].clientY - st.lastY,
      );
      st.lastX = touches[0].clientX;
      st.lastY = touches[0].clientY;

      const totalX = pointerRemRef.current.x + rawDx;
      const totalY = pointerRemRef.current.y + rawDy;
      const dx = Math.trunc(totalX);
      const dy = Math.trunc(totalY);
      pointerRemRef.current = { x: totalX - dx, y: totalY - dy };
      if (dx !== 0 || dy !== 0) {
        send({ type: "mouse_move", dx, dy });
      }
    } else if (touches.length >= 2) {
      const midX = (touches[0].clientX + touches[1].clientX) / 2;
      const midY = (touches[0].clientY + touches[1].clientY) / 2;
      if (st.fingers !== 2) {
        st.fingers = 2;
        st.lastX = midX;
        st.lastY = midY;
        st.scrollRem = 0;
        return;
      }
      const deltaY = midY - st.lastY;
      st.totalDist += Math.hypot(midX - st.lastX, deltaY);
      st.lastX = midX;
      st.lastY = midY;
      st.scrollRem += deltaY;

      const stepPx = 18;
      while (Math.abs(st.scrollRem) >= stepPx) {
        const dir = st.scrollRem > 0 ? 1 : -1;
        send({ type: "mouse_scroll", dy: dir });
        st.scrollRem -= dir * stepPx;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!connected) return;
    if (e.touches.length > 0) return;
    setTouchActive(false);
    pointerRemRef.current = { x: 0, y: 0 };

    const st = touchStateRef.current;
    const elapsed = Date.now() - st.startTime;
    if (st.totalDist < 8 && elapsed < 280) {
      if (st.fingers === 1) {
        clickMouseButton("left");
      } else if (st.fingers === 2) {
        clickMouseButton("right");
      }
    }
    st.fingers = 0;
  };

  const handleMobileLiveChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!connected) return;
    const val = e.target.value;
    if (val) {
      send({ type: "text_paste", text: val });
    }
    setMobileLiveText("");
  };

  const handleMobileLiveKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (!connected) return;
    if (e.key === "Backspace" || e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      send({ type: "key_event", key: e.key, pressed: true });
      window.setTimeout(() => {
        send({ type: "key_event", key: e.key, pressed: false });
      }, 25);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent-primary)]" />
            Live Keyboard & Paste
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isTouchDevice ? (
            <div className="space-y-1.5">
              <Input
                ref={mobileInputRef}
                value={mobileLiveText}
                onChange={handleMobileLiveChange}
                onKeyDown={handleMobileLiveKeyDown}
                onFocus={() => setKeyboardActive(true)}
                onBlur={() => setKeyboardActive(false)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Tap here to type live on Steam Deck..."
                disabled={!connected}
                className={
                  keyboardActive
                    ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                    : ""
                }
              />
              <p className="text-[11px] text-[var(--text-muted)]">
                Characters, Backspace, and Enter are sent immediately as you
                type.
              </p>
            </div>
          ) : (
            <div
              tabIndex={0}
              onFocus={() => setKeyboardActive(true)}
              onBlur={() => {
                setKeyboardActive(false);
                releaseHeldKeys();
              }}
              onKeyDown={handleKeyDown}
              onKeyUp={handleKeyUp}
              className={`rounded-lg border border-dashed p-4 text-center text-sm transition-colors outline-none ${
                keyboardActive
                  ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  : "border-[var(--border-default)] bg-[var(--bg-base)] text-[var(--text-muted)]"
              }`}
            >
              {keyboardActive
                ? "Keyboard capture active — type directly to send to Steam Deck"
                : "Click here to capture laptop keyboard input"}
            </div>
          )}

          <div className="flex gap-2">
            <Input
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handlePasteAndSend();
              }}
              placeholder="Type or paste URL, password, or command..."
              disabled={!connected}
            />
            <Button
              type="button"
              onClick={handlePasteAndSend}
              disabled={!connected || !pasteText}
            >
              <Send className="h-4 w-4" />
              Send
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={handlePasteFromClipboard}
              disabled={!connected}
              title="Paste from clipboard and send immediately"
            >
              <ClipboardPaste className="h-4 w-4" />
            </Button>
          </div>
          {clipboardNotice && (
            <p className="text-xs text-[var(--state-warning)]">
              {clipboardNotice}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2">
            {mouseMode === "touchpad" ? (
              <Hand className="h-4 w-4 text-[var(--accent-primary)]" />
            ) : (
              <Mouse className="h-4 w-4 text-[var(--accent-primary)]" />
            )}
            Mouse Control
          </CardTitle>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (document.pointerLockElement === lockAreaRef.current) {
                    document.exitPointerLock();
                  }
                  setMouseMode("touchpad");
                }}
                className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                  mouseMode === "touchpad"
                    ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Touchpad
              </button>
              <button
                type="button"
                onClick={() => setMouseMode("pointer_lock")}
                className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                  mouseMode === "pointer_lock"
                    ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Pointer Lock
              </button>
            </div>
            {mouseMode === "pointer_lock" &&
              (mouseLocked ? (
                <Badge variant="success">Active · Esc to exit</Badge>
              ) : (
                <Badge variant="default">Standby</Badge>
              ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {mouseMode === "touchpad" ? (
            <div className="space-y-2">
              <div
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchEnd}
                className={`flex h-44 touch-none select-none flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed p-4 text-center transition-colors ${
                  touchActive
                    ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                    : "border-[var(--border-default)] bg-[var(--bg-base)]"
                }`}
              >
                <Hand className="h-5 w-5 text-[var(--accent-primary)]" />
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Touchpad Area
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  1-finger drag to move · Tap = Left Click · 2-finger tap =
                  Right Click · 2-finger drag = Scroll
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!connected}
                  onPointerDown={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "left",
                        pressed: true,
                      });
                  }}
                  onPointerUp={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "left",
                        pressed: false,
                      });
                  }}
                  onPointerCancel={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "left",
                        pressed: false,
                      });
                  }}
                >
                  Left Click
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!connected}
                  onPointerDown={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "right",
                        pressed: true,
                      });
                  }}
                  onPointerUp={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "right",
                        pressed: false,
                      });
                  }}
                  onPointerCancel={() => {
                    if (connected)
                      send({
                        type: "mouse_button",
                        button: "right",
                        pressed: false,
                      });
                  }}
                >
                  Right Click
                </Button>
              </div>
            </div>
          ) : (
            <div
              ref={lockAreaRef}
              onMouseMove={(e) => {
                if (!mouseLocked || !connected) return;
                const rawDx = e.movementX * sensitivity;
                const rawDy = e.movementY * sensitivity;
                const totalX = pointerRemRef.current.x + rawDx;
                const totalY = pointerRemRef.current.y + rawDy;
                const dx = Math.trunc(totalX);
                const dy = Math.trunc(totalY);
                pointerRemRef.current = { x: totalX - dx, y: totalY - dy };
                if (dx !== 0 || dy !== 0) {
                  send({ type: "mouse_move", dx, dy });
                }
              }}
              onMouseDown={(e) => {
                if (!mouseLocked || !connected) return;
                e.preventDefault();
                const button = mapMouseButton(e.button);
                if (button) {
                  send({ type: "mouse_button", button, pressed: true });
                }
              }}
              onMouseUp={(e) => {
                if (!mouseLocked || !connected) return;
                e.preventDefault();
                const button = mapMouseButton(e.button);
                if (button) {
                  send({ type: "mouse_button", button, pressed: false });
                }
              }}
              onContextMenu={(e) => {
                if (mouseLocked) e.preventDefault();
              }}
              onWheel={(e) => {
                if (!mouseLocked || !connected) return;
                const dy = e.deltaY > 0 ? -1 : 1;
                send({ type: "mouse_scroll", dy });
              }}
              className={`flex h-36 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-4 text-center transition-colors ${
                mouseLocked
                  ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                  : "border-[var(--border-default)] bg-[var(--bg-base)]"
              }`}
            >
              {mouseLocked ? (
                <>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Controlling Steam Deck Mouse
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Move, click (Left / Right / Middle), or scroll freely. Press{" "}
                    <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                      Esc
                    </kbd>{" "}
                    to return mouse to your laptop.
                  </p>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    disabled={!connected}
                    onClick={startMouseControl}
                  >
                    <Mouse className="h-4 w-4" />
                    Mouse Control
                  </Button>
                  <p className="text-xs text-[var(--text-muted)]">
                    Locks laptop mouse to control Steam Deck directly. Press{" "}
                    <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                      Esc
                    </kbd>{" "}
                    anytime to exit.
                  </p>
                </>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <label
              htmlFor="mouse-sensitivity"
              className="text-xs text-[var(--text-muted)] shrink-0"
            >
              Sensitivity:{" "}
              <span className="font-mono text-[var(--text-primary)]">
                {sensitivity.toFixed(1)}x
              </span>
            </label>
            <input
              id="mouse-sensitivity"
              type="range"
              min={1}
              max={6}
              step={0.5}
              value={sensitivity}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSensitivity(next);
                localStorage.setItem(STORAGE_SENSITIVITY_KEY, String(next));
              }}
              style={
                {
                  "--slider-pct": `${((sensitivity - 1) / (6 - 1)) * 100}%`,
                } as React.CSSProperties
              }
              className="deck-slider w-full"
            />
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gamepad2 className="h-4 w-4 text-[var(--accent-primary)]" />
            Virtual Deck Controls
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex flex-col items-center gap-3">
            <div className="grid grid-cols-2 gap-1.5 w-32">
              <DeckButton
                btn="LT"
                label="L2"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <DeckButton
                btn="LB"
                label="L1"
                connected={connected}
                onTrigger={triggerGamepad}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 w-32">
              <div />
              <DeckButton
                btn="DPAD_UP"
                label={<ArrowUp className="h-4 w-4" />}
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="DPAD_LEFT"
                label={<ArrowLeft className="h-4 w-4" />}
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="DPAD_RIGHT"
                label={<ArrowRight className="h-4 w-4" />}
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="DPAD_DOWN"
                label={<ArrowDown className="h-4 w-4" />}
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <DeckButton
              btn="SELECT"
              label="⧉ View"
              className="px-3.5"
              connected={connected}
              onTrigger={triggerGamepad}
            />
            <DeckButton
              btn="STEAM"
              label="STEAM"
              className="px-4"
              connected={connected}
              onTrigger={triggerGamepad}
            />
            <DeckButton
              btn="START"
              label="☰ Menu"
              className="px-3.5"
              connected={connected}
              onTrigger={triggerGamepad}
            />
            <DeckButton
              btn="QAM"
              label="··· QAM"
              className="px-4"
              connected={connected}
              onTrigger={triggerGamepad}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!connected}
              onClick={triggerSteamKeyboard}
              title="Toggle Steam On-Screen Keyboard (STEAM + X)"
              className="px-3"
            >
              <Keyboard className="h-3.5 w-3.5" />
              OSK
            </Button>
          </div>

          <div className="flex flex-col items-center gap-3">
            <div className="grid grid-cols-2 gap-1.5 w-32">
              <DeckButton
                btn="RB"
                label="R1"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <DeckButton
                btn="RT"
                label="R2"
                connected={connected}
                onTrigger={triggerGamepad}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 w-32">
              <div />
              <DeckButton
                btn="Y"
                label="Y"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="X"
                label="X"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="B"
                label="B"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
              <DeckButton
                btn="A"
                label="A"
                connected={connected}
                onTrigger={triggerGamepad}
              />
              <div />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
