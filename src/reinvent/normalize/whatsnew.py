from __future__ import annotations

import re

from reinvent.store import LocalStore
from reinvent.text import clean_text, lead

# Category tags of the What's New feed -> display names.
CATEGORY_LABELS: dict[str, dict[str, str]] = {
    "analytics": {"ko": "분석", "en": "Analytics"},
    "application-services": {"ko": "애플리케이션 서비스", "en": "Application Services"},
    "applications": {"ko": "애플리케이션", "en": "Applications"},
    "artificial-intelligence": {"ko": "인공 지능", "en": "Artificial Intelligence"},
    "aws-marketplace-and-partners": {"ko": "AWS Marketplace 및 파트너", "en": "AWS Marketplace and Partners"},
    "blockchain": {"ko": "블록체인", "en": "Blockchain"},
    "business-productivity": {"ko": "비즈니스 생산성", "en": "Business Productivity"},
    "compute": {"ko": "컴퓨팅", "en": "Compute"},
    "contact-center": {"ko": "고객 센터", "en": "Contact Center"},
    "containers": {"ko": "컨테이너", "en": "Containers"},
    "containers-and-deployment": {"ko": "컨테이너 및 배포", "en": "Containers and Deployment"},
    "cost-management": {"ko": "비용 관리", "en": "Cost Management"},
    "customer-enablement": {"ko": "고객 지원", "en": "Customer Enablement"},
    "databases": {"ko": "데이터베이스", "en": "Databases"},
    "desktop-and-app-streaming": {"ko": "데스크톱 및 앱 스트리밍", "en": "Desktop and App Streaming"},
    "developer-tools": {"ko": "개발자 도구", "en": "Developer Tools"},
    "developers": {"ko": "개발자", "en": "Developers"},
    "front-end-web-mobile": {"ko": "프런트엔드 웹 및 모바일", "en": "Front-End Web and Mobile"},
    "game-development": {"ko": "게임 개발", "en": "Game Development"},
    "global-infrastructure": {"ko": "글로벌 인프라", "en": "Global Infrastructure"},
    "government-and-public-sector": {"ko": "정부 및 공공 부문", "en": "Government and Public Sector"},
    "internet-of-things": {"ko": "사물 인터넷", "en": "Internet of Things"},
    "management-and-governance": {"ko": "관리 및 거버넌스", "en": "Management and Governance"},
    "management-tools": {"ko": "관리 도구", "en": "Management Tools"},
    "media-services": {"ko": "미디어 서비스", "en": "Media Services"},
    "messaging": {"ko": "메시징", "en": "Messaging"},
    "migration": {"ko": "마이그레이션", "en": "Migration"},
    "mobile-services": {"ko": "모바일 서비스", "en": "Mobile Services"},
    "networking": {"ko": "네트워킹", "en": "Networking"},
    "networking-and-content-delivery": {"ko": "네트워킹 및 콘텐츠 전송", "en": "Networking and Content Delivery"},
    "partner-network": {"ko": "파트너 네트워크", "en": "Partner Network"},
    "quantum-technologies": {"ko": "양자 기술", "en": "Quantum Technologies"},
    "security-identity-and-compliance": {"ko": "보안, 자격 증명 및 규정 준수", "en": "Security, Identity and Compliance"},
    "serverless": {"ko": "서버리스", "en": "Serverless"},
    "storage": {"ko": "스토리지", "en": "Storage"},
    "support": {"ko": "지원", "en": "Support"},
    "other": {"ko": "기타", "en": "Other"},
}


def category_label(slug: str) -> dict[str, str]:
    known = CATEGORY_LABELS.get(slug)
    if known:
        return known
    english = slug.replace("-", " ").capitalize()
    return {"ko": english, "en": english}


PUBLIC_ID = re.compile(r"^[a-z0-9-]{1,160}$")
LATEST = 8


def _split(raw: dict) -> tuple[list[dict], list[str]]:
    """(entries that are published, public ids that are not), both in feed order.

    An id is left out when it cannot be a file name (a-z, 0-9, '-', up to 160 characters) or when an
    earlier entry already has it (two feed ids that differ only in case).
    """
    from reinvent.generate.whatsnew import public_id

    usable: list[dict] = []
    left_out: list[str] = []
    seen: set[str] = set()
    for entry in raw["items"]:
        public = public_id(entry)
        if PUBLIC_ID.fullmatch(public) and public not in seen:
            seen.add(public)
            usable.append(entry)
        else:
            left_out.append(public)
    return usable, left_out


def _usable(raw: dict) -> list[dict]:
    """The entries that are published; the others are left out of every published file."""
    return _split(raw)[0]


def unusable_ids(raw: dict) -> list[str]:
    """Public ids that are left out of the published files, in feed order."""
    return _split(raw)[1]


def build_whatsnew(raw: dict, generated: dict[str, dict] | None = None, insights: dict[str, dict] | None = None) -> dict:
    """The full What's New list: items by category, without session mapping yet."""
    from reinvent.generate.insights import current
    from reinvent.generate.whatsnew import item_hash, public_id

    generated = generated or {}
    insights = insights or {}
    counts: dict[str, int] = {}
    items: list[dict] = []
    for entry in _usable(raw):
        written = generated.get(public_id(entry))
        if written and written.get("inputHash") != item_hash(entry):
            written = None
        categories = entry["categories"] or [written["category"] if written else "other"]
        for category in categories:
            counts[category] = counts.get(category, 0) + 1
        summary = lead(clean_text(entry["bodyHtml"]), sentences=2, limit=300)
        items.append({
            "id": public_id(entry),
            "date": entry["date"],
            "url": entry["url"],
            "title": {"ko": written["title"] if written else entry["title"], "en": entry["title"]},
            "summary": {"ko": written["summary"] if written else summary, "en": summary},
            "categories": categories,
            "products": entry["products"],
            "sessions": [],
            "insight": current(insights.get(public_id(entry)), entry) is not None,
        })
    categories = [
        {"id": slug, "label": category_label(slug), "count": counts[slug]}
        for slug in sorted(counts, key=lambda slug: (-counts[slug], slug))
    ]
    return {
        "year": raw["year"],
        "range": {"from": raw["from"], "to": raw["to"]},
        "categories": categories,
        "items": items,
    }


def build_whatsnew_files(raw: dict, generated: dict[str, dict] | None = None, insights: dict[str, dict] | None = None) -> dict[str, dict]:
    """Every published What's New file of one year: public key -> content."""
    from reinvent.generate.insights import current

    insights = insights or {}
    year = raw["year"]
    entries = _usable(raw)  # the same entries, in the same order, as the items of the full list
    full = build_whatsnew(raw, generated, insights)
    base = f"public/data/whatsnew/{year}"
    files: dict[str, dict] = {f"{base}.json": full}

    posted = {item["id"]: entry["postedAt"] for item, entry in zip(full["items"], entries)}
    by_month: dict[str, list[dict]] = {}
    for item in full["items"]:
        by_month.setdefault(item["date"][:7], []).append(item)
    months = sorted(by_month, reverse=True)
    for month in months:
        newest_first = sorted(by_month[month], key=lambda item: posted[item["id"]], reverse=True)
        files[f"{base}/months/{month}.json"] = {"year": year, "month": month, "items": newest_first}

    files[f"{base}/index.json"] = {
        "year": year,
        "range": full["range"],
        "updatedAt": raw["fetchedAt"],
        "total": len(full["items"]),
        "categories": full["categories"],
        "months": [{"id": month, "count": len(by_month[month])} for month in months],
        "latest": full["items"][:LATEST],
    }

    for item, entry in zip(full["items"], entries):
        files[f"{base}/items/{item['id']}.json"] = {
            "id": item["id"],
            "year": year,
            "date": item["date"],
            "url": item["url"],
            "title": item["title"],
            "summary": item["summary"],
            "categories": item["categories"],
            "products": item["products"],
            "insight": current(insights.get(item["id"]), entry),
            "sessions": [],
        }
    return files


def publish_whatsnew(store: LocalStore, raw: dict) -> dict:
    """Write every What's New file of a year and remove the ones it no longer has; returns counts.

    `skipped` counts the announcements left out because their id cannot be a file name.
    """
    from reinvent.generate.insights import load_insights
    from reinvent.generate.whatsnew import load_generated

    year = raw["year"]
    files = build_whatsnew_files(raw, load_generated(store, year), load_insights(store, year))
    for key, content in files.items():
        store.write_json(key, content)
    for key in store.list(f"public/data/whatsnew/{year}"):
        if key not in files:
            store.delete(key)
    full = files[f"public/data/whatsnew/{year}.json"]
    return {
        "items": len(full["items"]),
        "categories": len(full["categories"]),
        "months": sum(1 for key in files if "/months/" in key),
        "insights": sum(1 for item in full["items"] if item["insight"]),
        "skipped": len(unusable_ids(raw)),
    }
