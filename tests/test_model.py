from reinvent.normalize.model import LabelBook


def test_label_book_returns_slugs_and_keeps_the_first_english_name():
    book = LabelBook()
    assert book.slug("topic", "Security & Identity") == "security-identity"
    assert book.slug("topic", "Security  &  Identity") == "security-identity"
    assert book.slug("venue", "Wynn/Encore") == "wynn-encore"
    assert book.as_dict() == {
        "topic": {"security-identity": "Security & Identity"},
        "venue": {"wynn-encore": "Wynn/Encore"},
    }


def test_label_book_starts_empty():
    assert LabelBook().as_dict() == {}
