import pytest

from reinvent.normalize.labels import KO, LEVEL_LABELS, day_label, label
from reinvent.slug import slugify

# Every value the 2026 catalog used on 2026-11-18, plus the types the video normalizer adds.
VOCABULARY = {
    "type": [
        "Chalk talk", "Breakout session", "Workshop", "Lightning talk", "Builders' session", "Code talk",
        "Featured experience", "Meetup", "Lab", "Gamified learning", "Mainstage", "Bootcamp", "Expo",
        "Event service", "Exam prep", "Keynote", "Innovation talk", "Partner session", "Keynote customer segment",
    ],
    "topic": [
        "Artificial Intelligence", "Security & Identity", "Cloud Operations", "Architecture", "Business Agents",
        "Migration & Modernization", "Developer Tools", "Industry Solutions", "Compute", "Serverless", "Analytics",
        "Databases", "Containers", "Storage", "Networking & Content Delivery", "Application Integration",
        "Hybrid Cloud & Multicloud", "Open Source", "Business Applications",
    ],
    "role": [
        "Developer / Engineer", "Solution / Systems Architect", "IT Professional / Technical Manager",
        "DevOps Engineer", "IT Executive", "Business Executive", "Cloud Security Specialist", "Data Engineer",
        "IT Administrator", "Academic / Researcher", "Data Scientist", "System Administrator",
        "Advisor / Consultant", "Entrepreneur (Founder/Co-Founder)", "Tech Explorer", "Sales / Marketing",
        "Student", "Venture Capitalist", "Press / Media Analyst",
    ],
    "industry": [
        "Financial Services", "Media & Entertainment", "Government", "Healthcare & Life Sciences",
        "Retail & Consumer Goods", "Automotive", "Telecommunications", "Manufacturing & Industrial",
        "Advertising & Marketing", "Games", "Software & Internet", "Education", "Energy & Utilities", "Sports",
        "Travel & Hospitality", "Nonprofit", "Professional Services",
    ],
    "interest": [
        "Agentic AI", "Generative AI", "Innovation & Transformation", "Cost Optimization", "DevOps", "Automation",
        "Monitoring & Observability", "Governance, Risk & Compliance", "Resilience", "Global Infrastructure",
        "Application Security", "Machine Learning", "Lambda-Based Applications", "Identity & Access Management",
        "DevSecOps", "Network & Infrastructure Security", "Training & Certification", "Event-Driven Architecture",
        "Well-Architected Framework", "Data Protection", "Threat Detection & Incident Response",
        "Management & Governance", "Kubernetes", "Responsible AI", "Partner Enablement", "Edge Computing",
        "Amazon Builds on AWS", "Disaster Response & Recovery", "Customer Enablement", "Business Intelligence",
        "Tech for Impact", "Open Data", "VMware", "Culture of Security", "Microsoft & .NET",
        "Front-End Web & Mobile", "SaaS", "Cryptography and Post-Quantum", "Digital Sovereignty",
        "Workforce Development", "Zero Trust", "SAP", "Robotics", "Threat Intelligence", "Internet of Things",
        "Sustainability", "Oracle", "Quantum Technologies", "Blockchain", "Inclusion", "Privacy",
    ],
    "feature": [
        "Discussion", "Lecture-style", "Hands-on", "AWS Partners", "Peer networking", "Customer story",
        "Community-led", "Self-paced",
    ],
}


@pytest.mark.parametrize("dimension", sorted(VOCABULARY))
def test_every_catalog_value_has_a_korean_name(dimension):
    missing = [value for value in VOCABULARY[dimension] if slugify(value) not in KO[dimension]]
    assert missing == []


def test_label_uses_korean_only_for_korean():
    assert label("topic", "security-identity", "Security & Identity", "ko") == "보안 및 자격 증명"
    assert label("topic", "security-identity", "Security & Identity", "en") == "Security & Identity"


def test_label_falls_back_to_english_for_unknown_values_and_proper_names():
    assert label("service", "amazon-redshift", "Amazon Redshift", "ko") == "Amazon Redshift"
    assert label("venue", "mgm-grand", "MGM Grand", "ko") == "MGM Grand"
    assert label("venue", "various-locations", "Various Locations", "ko") == "여러 장소"
    assert label("topic", "brand-new-topic", "Brand New Topic", "ko") == "Brand New Topic"


def test_level_labels():
    assert sorted(LEVEL_LABELS) == [100, 200, 300, 400, 500]
    assert LEVEL_LABELS[300] == {"en": "300 – Advanced", "ko": "300 – 고급"}


def test_day_label():
    assert day_label("2026-11-30", "ko") == "11월 30일 (월)"
    assert day_label("2026-11-30", "en") == "Mon, Nov 30"
    assert day_label("2026-12-04", "ko") == "12월 4일 (금)"
    assert day_label("2026-12-04", "en") == "Fri, Dec 4"
