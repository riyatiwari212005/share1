// ── Session (one per browser tab, stored in sessionStorage) ────────────────────────
const SESSION_ID = (() => {
    let id = sessionStorage.getItem("chat_session_id");
    if (!id) {
        id = "s-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
        sessionStorage.setItem("chat_session_id", id);
    }
    return id;
})();

const messagesEl = document.getElementById("chatMessages");
const inputEl = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");
const charCountEl = document.getElementById("charCount");
const statusDot = document.getElementById("statusDot");

const MAX_CHARS = 2000;

// ── HTML helpers ──────────────────────────────────────────────────────────────
function escapeHtml(str) {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** Minimal Markdown renderer: code fences, inline code, bold, newlines */
function renderContent(raw) {
    // Split on fenced code blocks so we don't touch code content
    const parts = raw.split(/(```[\s\S]*?```)/g);
    return parts.map((part, i) => {
        if (i % 2 === 1) {
            // code block — strip ``` fence + optional language hint
            const inner = part.replace(/^```\w*\n?/, "").replace(/\n?```$/, "");
            return `<pre><code>${escapeHtml(inner)}</code></pre>`;
        }
        let s = escapeHtml(part);
        s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>");          // inline code
        s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");    // bold
        s = s.replace(/\n/g, "<br>");                               // newlines
        return s;
    }).join("");
}

function formatTime(date) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ── Feedback ──────────────────────────────────────────────────────────────────
async function sendFeedback(messageId, rating, btnEl) {
    try {
        await fetch("/api/feedback", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message_id: messageId, rating, session_id: SESSION_ID }),
        });
        btnEl.closest(".feedback-btns").querySelectorAll("button").forEach(b => {
            b.disabled = true;
            b.style.opacity = b === btnEl ? "1" : "0.3";
        });
    } catch { /* ignore */ }
}

// ── Meta row (time + confidence + copy + thumbs) ─────────────────────────────────
function addMetaRow(wrapper, text, confidence) {
    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const timeSpan = document.createElement("span");
    timeSpan.className = "msg-time";
    timeSpan.textContent = formatTime(new Date());
    meta.appendChild(timeSpan);

    if (confidence !== undefined) {
        const badge = document.createElement("span");
        badge.className = "conf-badge " + (
            confidence >= 0.8 ? "conf-high" :
                confidence >= 0.5 ? "conf-mid" : "conf-low"
        );
        badge.textContent = confidence >= 0.8 ? "High" : confidence >= 0.5 ? "Mid" : "Low";
        badge.title = `Model confidence: ${Math.round(confidence * 100)}%`;
        meta.appendChild(badge);
    }

    const copyBtn = document.createElement("button");
    copyBtn.className = "copy-btn";
    copyBtn.textContent = "Copy";
    copyBtn.title = "Copy message";
    copyBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(text).then(() => {
            copyBtn.textContent = "Copied!";
            setTimeout(() => (copyBtn.textContent = "Copy"), 1600);
        }).catch(() => {
            const ta = document.createElement("textarea");
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
            copyBtn.textContent = "Copied!";
            setTimeout(() => (copyBtn.textContent = "Copy"), 1600);
        });
    });
    meta.appendChild(copyBtn);

    const msgId = Date.now().toString();
    const fbRow = document.createElement("span");
    fbRow.className = "feedback-btns";
    const thumbUp = document.createElement("button");
    thumbUp.className = "copy-btn";
    thumbUp.textContent = "👍";
    thumbUp.title = "Good response";
    thumbUp.addEventListener("click", () => sendFeedback(msgId, "positive", thumbUp));
    const thumbDown = document.createElement("button");
    thumbDown.className = "copy-btn";
    thumbDown.textContent = "👎";
    thumbDown.title = "Bad response";
    thumbDown.addEventListener("click", () => sendFeedback(msgId, "negative", thumbDown));
    fbRow.appendChild(thumbUp);
    fbRow.appendChild(thumbDown);
    meta.appendChild(fbRow);
    wrapper.appendChild(meta);
}

// ── Suggestion chips ─────────────────────────────────────────────────────────────────
async function loadSuggestions(lastResponse) {
    hideSuggestions();
    try {
        const res = await fetch("/api/suggest", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ last_response: lastResponse, session_id: SESSION_ID }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.suggestions || data.suggestions.length === 0) return;
        const chips = document.getElementById("suggestionChips");
        data.suggestions.forEach(q => {
            const btn = document.createElement("button");
            btn.className = "chip";
            btn.textContent = q;
            btn.addEventListener("click", () => {
                inputEl.value = q;
                hideSuggestions();
                sendMessage();
            });
            chips.appendChild(btn);
        });
        chips.style.display = "flex";
    } catch { /* ignore */ }
}

function hideSuggestions() {
    const chips = document.getElementById("suggestionChips");
    chips.innerHTML = "";
    chips.style.display = "none";
}

// ── Export chat ────────────────────────────────────────────────────────────────────
function exportChat() {
    const out = [];
    document.querySelectorAll(".message").forEach(el => {
        const role = el.classList.contains("user") ? "user" : "assistant";
        const bubble = el.querySelector(".bubble");
        if (bubble) out.push({ role, text: bubble.textContent.trim() });
    });
    const blob = new Blob(
        [JSON.stringify({ session_id: SESSION_ID, exported_at: new Date().toISOString(), messages: out }, null, 2)],
        { type: "application/json" }
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `chat-${SESSION_ID}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
}

// ── Append a bubble to the chat ───────────────────────────────────────────────
function appendMessage(text, role, date = null) {
    const now = date instanceof Date ? date : new Date();

    const wrapper = document.createElement("div");
    wrapper.className = `message ${role}`;

    // Bubble
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (role === "bot") {
        bubble.innerHTML = renderContent(text);
    } else {
        bubble.textContent = text;
    }
    wrapper.appendChild(bubble);

    // Meta row: time + copy button (bot only)
    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const timeSpan = document.createElement("span");
    timeSpan.className = "msg-time";
    timeSpan.textContent = formatTime(now);
    meta.appendChild(timeSpan);

    if (role === "bot") {
        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.title = "Copy message";
        copyBtn.addEventListener("click", () => {
            navigator.clipboard.writeText(text).then(() => {
                copyBtn.textContent = "Copied!";
                setTimeout(() => (copyBtn.textContent = "Copy"), 1600);
            }).catch(() => {
                // fallback for non-HTTPS
                const ta = document.createElement("textarea");
                ta.value = text;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
                copyBtn.textContent = "Copied!";
                setTimeout(() => (copyBtn.textContent = "Copy"), 1600);
            });
        });
        meta.appendChild(copyBtn);

        // Thumbs up / thumbs down
        const msgId = Date.now().toString();
        const fbRow = document.createElement("span");
        fbRow.className = "feedback-btns";

        const thumbUp = document.createElement("button");
        thumbUp.className = "copy-btn";
        thumbUp.textContent = "👍";
        thumbUp.title = "Good response";
        thumbUp.addEventListener("click", () => sendFeedback(msgId, "positive", thumbUp));

        const thumbDown = document.createElement("button");
        thumbDown.className = "copy-btn";
        thumbDown.textContent = "👎";
        thumbDown.title = "Bad response";
        thumbDown.addEventListener("click", () => sendFeedback(msgId, "negative", thumbDown));

        fbRow.appendChild(thumbUp);
        fbRow.appendChild(thumbDown);
        meta.appendChild(fbRow);
    }

    wrapper.appendChild(meta);
    messagesEl.appendChild(wrapper);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
}

// ── Typing indicator ──────────────────────────────────────────────────────────
function showTyping() {
    const wrapper = document.createElement("div");
    wrapper.className = "message bot";
    wrapper.id = "typingIndicator";
    const bubble = document.createElement("div");
    bubble.className = "bubble typing-dots";
    bubble.innerHTML = "<span></span><span></span><span></span>";
    wrapper.appendChild(bubble);
    messagesEl.appendChild(wrapper);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

function removeTyping() {
    const el = document.getElementById("typingIndicator");
    if (el) el.remove();
}

// ── Status dot ────────────────────────────────────────────────────────────────
async function checkHealth() {
    try {
        const res = await fetch("/api/health");
        if (res.ok) {
            statusDot.style.background = "#22c55e";  // green = online
            statusDot.title = "Server online";
        } else {
            throw new Error();
        }
    } catch {
        statusDot.style.background = "#ef4444";  // red = offline
        statusDot.title = "Server offline";
    }
}

// ── Load history from server ──────────────────────────────────────────────────
async function loadHistory() {
    try {
        const res = await fetch(`/api/history?limit=50&session_id=${encodeURIComponent(SESSION_ID)}`);
        if (!res.ok) throw new Error("history unavailable");
        const data = await res.json();

        if (!data.messages || data.messages.length === 0) {
            appendMessage("Hello! How can I help you today?", "bot");
            return;
        }

        for (const msg of data.messages) {
            const role = msg.role === "user" ? "user" : "bot";
            // Strip stored prefix ("User: " / "Assistant: ") for clean display
            const text = msg.text.replace(/^(User|Assistant):\s*/, "");
            const date = msg.timestamp ? new Date(msg.timestamp) : null;
            appendMessage(text, role, date);
        }
    } catch {
        appendMessage("Hello! How can I help you today?", "bot");
    }
}

// ── Clear history ─────────────────────────────────────────────────────────────
async function clearHistory() {
    if (!confirm("Clear all chat history? This cannot be undone.")) return;

    try {
        await fetch(`/api/history?session_id=${encodeURIComponent(SESSION_ID)}`, { method: "DELETE" });
    } catch {
        // ignore — clear UI regardless
    }

    messagesEl.innerHTML = "";
    appendMessage("History cleared. How can I help you?", "bot");
}

// ── Send message (SSE streaming) ─────────────────────────────────────────────
async function sendMessage() {
    const text = inputEl.value.trim();
    if (!text || sendBtn.disabled) return;

    hideSuggestions();
    appendMessage(text, "user");
    inputEl.value = "";
    inputEl.style.height = "auto";
    charCountEl.textContent = "0 / 2000";
    charCountEl.classList.remove("warn");
    sendBtn.disabled = true;
    showTyping();

    try {
        const res = await fetch("/api/chat/stream", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: text, session_id: SESSION_ID }),
        });

        removeTyping();

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            appendMessage(`Error: ${err.detail || res.statusText}`, "bot");
            return;
        }

        // Streaming bot bubble — tokens rendered as they arrive
        const wrapper = document.createElement("div");
        wrapper.className = "message bot";
        const bubble = document.createElement("div");
        bubble.className = "bubble";
        wrapper.appendChild(bubble);
        messagesEl.appendChild(wrapper);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullText = "";
        let confidence = 1.0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n\n");
            buffer = lines.pop();
            for (const line of lines) {
                if (!line.startsWith("data: ")) continue;
                let payload;
                try { payload = JSON.parse(line.slice(6)); } catch { continue; }
                if (payload.token) {
                    fullText += payload.token;
                    bubble.innerHTML = renderContent(fullText);
                    messagesEl.scrollTop = messagesEl.scrollHeight;
                }
                if (payload.done) { confidence = payload.confidence ?? 1.0; }
                if (payload.error) { bubble.textContent = `Error: ${payload.error}`; }
            }
        }

        addMetaRow(wrapper, fullText, confidence);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        loadSuggestions(fullText);

    } catch {
        removeTyping();
        appendMessage("Network error — is the server running?", "bot");
    } finally {
        sendBtn.disabled = false;
        inputEl.focus();
    }
}

// ── Event listeners ───────────────────────────────────────────────────────────
inputEl.addEventListener("input", () => {
    // Auto-resize
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + "px";

    // Character counter
    const len = inputEl.value.length;
    charCountEl.textContent = `${len} / ${MAX_CHARS}`;
    if (len > MAX_CHARS) {
        charCountEl.classList.add("warn");
        sendBtn.disabled = true;
    } else {
        charCountEl.classList.remove("warn");
        sendBtn.disabled = false;
    }
});

inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

sendBtn.addEventListener("click", sendMessage);
clearBtn.addEventListener("click", clearHistory);
document.getElementById("exportBtn").addEventListener("click", exportChat);

// ── Init ────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
    checkHealth();
    loadHistory();
    const subtitle = document.querySelector(".subtitle");
    if (subtitle) subtitle.title = `Session: ${SESSION_ID}`;
});
