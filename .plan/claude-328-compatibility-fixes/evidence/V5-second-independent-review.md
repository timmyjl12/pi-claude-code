# Second independent review — 2026-11-19

The resumed second_opinion reviewer again returned NO-SHIP after verifying the T8 fixes:

1. High-only effort allowlists still expose minimal even though minimal maps to unsupported low. Adaptive rows with supportsEffort:false also expose levels the builder rejects. Selector and request policy need the same normalized allowlist.
2. Base IDs and [1m] variants share a route key, so discovery order can assign the wrong context route. Default handling also resolves the moving default alias to a pinned resolvedModel; default must be handled before resolvedModel and base/variant routes kept distinct.
3. AnthropicCapture recomputes incompleteToolCall on every message_stop. A late stop followed by a second message_stop clears the flag and can set complete=true. Make the flag sticky and extend the late-stop regression with a second terminal frame.

T9 addresses these before full validation and CLI cutover.
