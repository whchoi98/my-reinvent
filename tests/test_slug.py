import pytest

from reinvent.slug import slugify


@pytest.mark.parametrize(
    "value, expected",
    [
        ("Security & Identity", "security-identity"),
        ("Wynn/Encore", "wynn-encore"),
        ("Builders' session", "builders-session"),
        ("Builders’ session", "builders-session"),
        ("Amazon Elastic Compute Cloud (Amazon EC2)", "amazon-elastic-compute-cloud-amazon-ec2"),
        ("Entrepreneur (Founder/Co-Founder)", "entrepreneur-founder-co-founder"),
        ("Microsoft & .NET", "microsoft-net"),
        ("  Chalk talk ", "chalk-talk"),
    ],
)
def test_slugify(value, expected):
    assert slugify(value) == expected
