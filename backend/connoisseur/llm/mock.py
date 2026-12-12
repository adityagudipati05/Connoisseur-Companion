"""Offline provider: deterministic canned behaviour so the API + React UI can be developed with NO API keys.

It is intentionally simple (regex routing, templated answers). Health endpoint reports provider="mock" so the UI can
show a "demo mode" badge.
"""
from __future__ import annotations

import json
import re

from .base import AssistantTurn, LLMProvider, ToolCall, safe_json_text

_VIBES = ["moody", "romantic", "zen", "casual", "lively", "cozy", "intimate", "sun-drenched", "bohemian",
          "industrial", "upscale", "trendy", "minimalist", "rustic", "elegant"]


class MockProvider(LLMProvider):
    name = "mock"
    text_model = "mock-text"
    vision_model = "mock-vision"

    # --- extraction / repair (M1L1-style JSON)
    def chat(self, system, prompt, *, max_tokens=800, temperature=0.0):
        low = system.lower()
        if "planning agent" in low:
            req = re.search(r"Request:\s*(.*)", prompt)
            q = (req.group(1) if req else "your request").strip()
            return json.dumps({"steps": [f"Find candidate restaurants for: {q}", "Pick the best option and check its details"]})
        if "critic agent" in low:
            return "- (mock critic) Findings look consistent with the request.\n- Mention rating, price and vibe in the answer."
        if "final answer" in low:
            f = prompt.split("Findings:", 1)[-1].split("Critic notes:")[0].strip()
            return "(mock answer — set LLM_PROVIDER=watsonx|anthropic for real generations)\n\n" + f[:900]
        if "repair" in low:
            m = re.search(r"Original output:\s*(.*?)\n\s*Please fix", prompt, re.S)
            return safe_json_text(m.group(1) if m else "{}")
        para = prompt.split("Restaurant description:")[-1].split("Example:")[0]
        bold = re.findall(r"\*\*(.+?)\*\*", para)
        rating = re.search(r"(\d(?:\.\d+)?)\s*/\s*5", para)
        price = re.search(r"Price range:\s*(\${1,4})", para)
        names = [b for b in bold if "/5" not in b]
        data = {
            "name": names[1] if len(names) > 1 else (names[0] if names else "Unknown Restaurant"),
            "location": names[0] if names else "California",
            "type": names[3] if len(names) > 3 else "restaurant",
            "food_style": names[4] if len(names) > 4 else "various",
            "rating": float(rating.group(1)) if rating else None,
            "price_range": len(price.group(1)) if price else None,
            "signatures": [], "vibe": names[2] if len(names) > 2 else None,
            "environment": para.strip()[:80], "shortcomings": [],
        }
        return json.dumps(data)

    def vision(self, system, prompt, image, media_type="image/jpeg", *, max_tokens=300):
        return ("[mock caption] A plated dish with visible ingredients, neat presentation and warm colours "
                f"({len(image)} bytes analysed).")

    # --- agent
    def chat_with_tools(self, messages, tools, *, system=None, max_tokens=1024, temperature=0.2):
        names = {t["function"]["name"] for t in tools}
        last_user = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
        tool_msgs = []
        for m in reversed(messages):
            if m["role"] == "user":
                break
            if m["role"] == "tool":
                tool_msgs.append(m)
        if tool_msgs:
            return AssistantTurn(content=self._summarise(list(reversed(tool_msgs))))

        m0 = re.search(r"Overall request:\s*(.*)", last_user)
        if m0:
            last_user = m0.group(1).strip()
        text = last_user.lower()
        call = None
        m = re.search(r"(?:save|favou?rite|bookmark)\s+(.+?)\s*(?:to my favou?rites|as (?:a )?favou?rite)?[\?\.!]*$", last_user, re.I)
        if m and re.search(r"\b(save|favou?rite|bookmark)\b", text) and "save_favorite" in names:
            call = ("save_favorite", {"restaurant_name": m.group(1).strip()})
        elif "my favourites" in text or "my favorites" in text:
            call = ("list_favorites", {}) if "list_favorites" in names else None
        m = None if call else re.search(r"reviews?\s+(?:of|for|about)\s+(.+?)[\?\.!]*$", last_user, re.I)
        if m and "get_review" in names:
            call = ("get_review", {"restaurant_name": m.group(1).strip()})
        if not call:
            v = next((w for w in _VIBES if w in text), None)
            if v and "recommend_by_vibe" in names:
                call = ("recommend_by_vibe", {"vibe": v})
        if not call:
            m = re.search(r"(?:about|info on|information on|details (?:of|for))\s+(.+?)[\?\.!]*$", last_user, re.I)
            if m and "get_restaurant_info" in names:
                call = ("get_restaurant_info", {"restaurant_name": m.group(1).strip()})
        if not call and "semantic_search" in names:
            call = ("semantic_search", {"query": last_user, "k": 5})
        if not call:
            return AssistantTurn(content="(mock) I can look up restaurants, vibes and reviews — try asking about one.")
        return AssistantTurn(content="", tool_calls=[ToolCall(id=f"mock_{len(messages)}", name=call[0], args=call[1])])

    @staticmethod
    def _summarise(tool_msgs: list[dict]) -> str:
        try:
            data = json.loads(tool_msgs[-1]["content"])
        except Exception:
            return "(mock) I got a response from the tools but couldn't parse it."
        if data.get("status") in ("saved", "already_saved", "denied"):
            return "(mock) " + (f"Saved {data['favorite']['restaurant_name']} to your favourites." if "favorite" in data
                                else data.get("message", "Not saved."))
        if "favorites" in data:
            return "(mock) Your favourites: " + (", ".join(f["restaurant_name"] for f in data["favorites"]) or "none yet.")
        lines = ["(mock answer — set LLM_PROVIDER=watsonx|anthropic for real generations)"]
        if data.get("status") == "not_found":
            return lines[0] + "\n" + data.get("message", "Nothing found.")
        if "results" in data and data.get("status") == "found" and data["results"] and "reviewer" not in data["results"][0]:
            for r in data["results"][:5]:
                lines.append(f"- **{r['name']}** — {r.get('cuisine') or r.get('type')}, {r.get('location')}, "
                             f"rating {r.get('rating')}")
        elif "structured_matches" in data:
            for r in data["structured_matches"][:6]:
                lines.append(f"- **{r['name']}** ({r.get('location')}) — {', '.join(r.get('vibes') or [])}")
            if not data["structured_matches"]:
                lines.append("No structured matches; see text excerpts.")
        elif "reviewer" in data:
            lines.append(f"**{data['restaurant']}** — {data['rating']}/5 by {data['reviewer']}: {data['review_text'][:240]}")
        elif "results" in data:
            for r in data["results"][:5]:
                lines.append(f"- [{r['modality']}] {r.get('name') or r.get('snippet', '')[:60]} (score {r['fused']:.2f})")
        else:
            lines.append(json.dumps(data)[:300])
        return "\n".join(lines)
