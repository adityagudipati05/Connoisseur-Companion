"""M1L3 — interactive restaurant database manager (menu preserved), now on top of RestaurantRepository."""
from __future__ import annotations

from typing import Callable, Optional

from ..ingestion.restaurants import extract_draft
from ..llm import LLMProvider
from ..schemas import RestaurantDraft, RestaurantPatch
from ..store.repository import RestaurantRepository

MENU = ["1. Browse All (Names)", "2. View Detailed Record", "3. Add New Restaurant",
        "4. Edit Restaurant Info", "5. Delete Restaurant", "6. Exit"]
EDITABLE = ["name", "location", "type", "cuisine", "rating", "price_range", "signatures", "vibes",
            "environment", "description", "shortcomings"]
LIST_FIELDS = {"signatures", "vibes", "shortcomings"}


def _idx(raw: str, n: int) -> Optional[int]:
    raw = raw.strip()
    return int(raw) if raw.isdigit() and 0 <= int(raw) < n else None


def manage_restaurants(repo: RestaurantRepository, llm: Optional[LLMProvider] = None,
                       input_fn: Callable[[str], str] = input, print_fn: Callable[..., None] = print) -> None:
    while True:
        data = repo.all()
        print_fn(f"\n🏨 RESTAURANT DATABASE | Records: {len(data)}")
        for line in MENU:
            print_fn(line)
        choice = input_fn("\nAction: ").strip()

        if choice == "1":
            print_fn("\n--- Current Listings ---")
            for i, r in enumerate(data):
                print_fn(f"{i}: {r.name}")
        elif choice == "2":
            i = _idx(input_fn("Enter record index: "), len(data))
            print_fn("invalid index." if i is None else data[i].model_dump_json(indent=2))
        elif choice in ("3", "4", "5"):
            print_fn("\n❗ SECURITY WARNING: You are entering write-mode.")
            print_fn("Changes will be saved to the database immediately.")
            if input_fn("Are you sure? (type 'yes' to proceed): ").lower() != "yes":
                print_fn("Operation cancelled.")
                continue
            if choice == "3":
                para = input_fn("Enter new restaurant description: ").strip()
                if not para:
                    print_fn("Operation cancelled.")
                    continue
                try:
                    draft = extract_draft(para, llm) if llm else None
                except Exception:  # noqa: BLE001 — same fallback as M1L3: keep the raw text
                    draft = None
                repo.add(draft or RestaurantDraft(name=para[:60], description=para))
                print_fn("✅ Restaurant added.")
            else:
                i = _idx(input_fn(f"Enter record index to {'edit' if choice == '4' else 'delete'}: "), len(data))
                if i is None:
                    print_fn("invalid index.")
                    continue
                if choice == "5":
                    repo.delete(data[i].id)
                    print_fn("✅ Record deleted.")
                else:
                    cur, patch = data[i].model_dump(), {}
                    for key in EDITABLE:
                        val = input_fn(f"{key} [{cur.get(key)}]: ").strip()
                        if val:
                            patch[key] = [x.strip() for x in val.split(",") if x.strip()] if key in LIST_FIELDS else val
                    try:
                        repo.update(data[i].id, RestaurantPatch(**patch))
                        print_fn("✅ Record updated.")
                    except Exception as e:  # noqa: BLE001
                        print_fn(f"Invalid value ({e}). Nothing changed.")
        elif choice == "6":
            break
        else:
            print_fn("Invalid input.")
