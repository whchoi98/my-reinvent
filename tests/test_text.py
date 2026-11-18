from reinvent.text import clean_text, lead


def test_clean_text_removes_markup_and_collapses_space():
    assert clean_text("<p>Build &amp; ship.</p>\n<p>Faster.</p>") == "Build & ship. Faster."
    assert clean_text(None) == ""


def test_lead_takes_the_first_sentences():
    text = "Learn practical strategies. Walk away with a plan! And more."
    assert lead(text) == "Learn practical strategies."
    assert lead(text, sentences=2) == "Learn practical strategies. Walk away with a plan!"
    assert lead("") == ""


def test_lead_shortens_a_long_sentence():
    shortened = lead("word " * 100, limit=20)
    assert len(shortened) == 20
    assert shortened.endswith("…")
