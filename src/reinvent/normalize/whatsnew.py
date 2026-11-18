from __future__ import annotations

from reinvent.store import LocalStore
from reinvent.text import clean_text, lead

# Category tags of the What's New feed -> display names.
CATEGORY_LABELS: dict[str, dict[str, str]] = {
    "analytics": {"ko": "분석", "en": "Analytics"},
    "application-services": {"ko": "애플리케이션 서비스", "en": "Application Services"},
    "applications": {"ko": "애플리케이션", "en": "Applications"},
    "artificial-intelligence": {"ko": "인공 지능", "en": "Artificial Intelligence"},
    "aws-marketplace-and-partners": {"ko": "AWS Marketplace 및 파트너", "en": "AWS Marketplace and Partners"},
    "business-productivity": {"ko": "비즈니스 생산성", "en": "Business Productivity"},
    "compute": {"ko": "컴퓨팅", "en": "Compute"},
    "contact-center": {"ko": "고객 센터", "en": "Contact Center"},
    "containers": {"ko": "컨테이너", "en": "Containers"},
    "cost-management": {"ko": "비용 관리", "en": "Cost Management"},
    "customer-enablement": {"ko": "고객 지원", "en": "Customer Enablement"},
    "databases": {"ko": "데이터베이스", "en": "Databases"},
    "desktop-and-app-streaming": {"ko": "데스크톱 및 앱 스트리밍", "en": "Desktop and App Streaming"},
    "developer-tools": {"ko": "개발자 도구", "en": "Developer Tools"},
    "front-end-web-mobile": {"ko": "프런트엔드 웹 및 모바일", "en": "Front-End Web and Mobile"},
    "game-development": {"ko": "게임 개발", "en": "Game Development"},
    "global-infrastructure": {"ko": "글로벌 인프라", "en": "Global Infrastructure"},
    "internet-of-things": {"ko": "사물 인터넷", "en": "Internet of Things"},
    "management-and-governance": {"ko": "관리 및 거버넌스", "en": "Management and Governance"},
    "management-tools": {"ko": "관리 도구", "en": "Management Tools"},
    "media-services": {"ko": "미디어 서비스", "en": "Media Services"},
    "messaging": {"ko": "메시징", "en": "Messaging"},
    "migration": {"ko": "마이그레이션", "en": "Migration"},
    "networking": {"ko": "네트워킹", "en": "Networking"},
    "networking-and-content-delivery": {"ko": "네트워킹 및 콘텐츠 전송", "en": "Networking and Content Delivery"},
    "partner-network": {"ko": "파트너 네트워크", "en": "Partner Network"},
    "quantum-technologies": {"ko": "양자 기술", "en": "Quantum Technologies"},
    "security-identity-and-compliance": {"ko": "보안, 자격 증명 및 규정 준수", "en": "Security, Identity and Compliance"},
    "serverless": {"ko": "서버리스", "en": "Serverless"},
    "storage": {"ko": "스토리지", "en": "Storage"},
    "other": {"ko": "기타", "en": "Other"},
}


def category_label(slug: str) -> dict[str, str]:
    known = CATEGORY_LABELS.get(slug)
    if known:
        return known
    english = slug.replace("-", " ").capitalize()
    return {"ko": english, "en": english}


def build_whatsnew(raw: dict, generated: dict[str, dict] | None = None) -> dict:
    """The published What's New file: items by category, without session mapping yet."""
    from reinvent.generate.whatsnew import item_hash, public_id

    generated = generated or {}
    counts: dict[str, int] = {}
    items: list[dict] = []
    for entry in raw["items"]:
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


def publish_whatsnew(store: LocalStore, raw: dict) -> dict:
    from reinvent.generate.whatsnew import load_generated

    public = build_whatsnew(raw, load_generated(store, raw["year"]))
    store.write_json(f"public/data/whatsnew/{raw['year']}.json", public)
    return public
