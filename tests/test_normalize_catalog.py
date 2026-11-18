import pytest

from reinvent.normalize.catalog import base_code, normalize_catalog


def attr(attribute_id, value):
    return {"attribute_id": attribute_id, "attribute": attribute_id, "value": value}


FULL_ATTRS = [
    attr("Level", "300 – Advanced"),
    attr("Topic", "Analytics"),
    attr("Services", "Amazon Redshift"),
    attr("Venue", "MGM Grand"),
    attr("Role", "Data Engineer"),
    attr("AreaofInterest", "Cost Optimization"),
    attr("Industry", "Financial Services"),
    attr("Features", "Discussion"),
    attr("HideSpeakers", "No"),
]


def item(code, *, kind="Chalk talk", date="2026-11-30", start="16:00", end="17:00",
         room="MGM Grand | Level 3 | Premier 311", attrs=None, participants=None,
         title="Tips for querying Apache Iceberg", abstract="Learn practical strategies. Walk away with a plan."):
    return {
        "code": code,
        "title": title,
        "abstract": abstract,
        "type": kind,
        "times": [{"date": date, "startTime": start, "endTime": end, "room": room}],
        "attributevalues": FULL_ATTRS if attrs is None else attrs,
        "participants": [
            {"fullName": "Nita Shah", "companyName": "AWS", "jobTitle": "Sr. WW SSA SQL Analytics"}
        ] if participants is None else participants,
    }


def only(items):
    result = normalize_catalog(items, 2026)
    assert len(result.sessions) == 1
    return result.sessions[0]


@pytest.mark.parametrize(
    "code, expected",
    [
        ("ANT319", "ANT319"),
        ("ANT319-R", "ANT319"),
        ("ANT319-R1", "ANT319"),
        ("DAT318-S", "DAT318-S"),
        ("AIM123-S-R1", "AIM123-S"),
        ("SVC001-D3", "SVC001"),
        ("AIM2214", "AIM2214"),
    ],
)
def test_base_code(code, expected):
    assert base_code(code) == expected


def test_repeats_become_one_session_with_sorted_times():
    session = only([
        item("ANT319-R1", date="2026-12-02", start="10:00", end="11:00", room="Venetian | Level 2 | Titian 2204",
             attrs=[attr("Level", "300 – Advanced"), attr("Topic", "Analytics"), attr("Venue", "Venetian")]),
        item("ANT319-R"),
    ])
    assert session.key == "2026-ANT319"
    assert session.code == "ANT319"
    assert session.year == 2026
    assert session.title == {"en": "Tips for querying Apache Iceberg", "ko": None}
    assert session.abstract == {"en": "Learn practical strategies. Walk away with a plan.", "ko": None}
    assert session.source_abstract == "catalog"
    assert session.type == "chalk-talk"
    assert session.level == 300
    assert session.topics == ["analytics"]
    assert session.services == ["amazon-redshift"]
    assert session.roles == ["data-engineer"]
    assert session.industries == ["financial-services"]
    assert session.interests == ["cost-optimization"]
    assert session.features == ["discussion"]
    assert [(t.date, t.start, t.end, t.venue, t.room) for t in session.times] == [
        ("2026-11-30", "16:00", "17:00", "mgm-grand", "MGM Grand | Level 3 | Premier 311"),
        ("2026-12-02", "10:00", "11:00", "venetian", "Venetian | Level 2 | Titian 2204"),
    ]
    assert [(s.name, s.company, s.title) for s in session.speakers] == [
        ("Nita Shah", "AWS", "Sr. WW SSA SQL Analytics")
    ]
    assert session.video is None
    assert session.new_launch is False


def test_sessions_are_sorted_by_key_and_sponsor_codes_stay_apart():
    result = normalize_catalog([item("SEC101-S"), item("SEC101"), item("ANT319")], 2026)
    assert [s.key for s in result.sessions] == ["2026-ANT319", "2026-SEC101", "2026-SEC101-S"]


def test_labels_keep_the_original_english_names():
    result = normalize_catalog(
        [item("SEC101", attrs=[attr("Topic", "Security & Identity"), attr("Venue", "Wynn/Encore")])], 2026
    )
    assert result.year == 2026
    assert result.labels["topic"] == {"security-identity": "Security & Identity"}
    assert result.labels["venue"] == {"wynn-encore": "Wynn/Encore"}
    assert result.labels["type"] == {"chalk-talk": "Chalk talk"}


def test_level_absent_or_no_level_is_none():
    assert only([item("EXP001", attrs=[attr("Level", "No Level")])]).level is None
    assert only([item("EXP002", attrs=[])]).level is None


def test_values_marked_dnu_are_dropped():
    session = only([item("SVS201", attrs=[attr("AreaofInterest", "DNU - Serverless"), attr("AreaofInterest", "Kubernetes")])])
    assert session.interests == ["kubernetes"]


def test_hidden_speakers_are_not_published():
    assert only([item("KEY001", attrs=[attr("HideSpeakers", "Yes")])]).speakers == []


def test_new_launch_from_either_attribute():
    assert only([item("AIM901", attrs=[attr("Newlaunchsessions", "New launches")])]).new_launch is True
    assert only([item("AIM902", attrs=[attr("SessionAppendices", "New launch")])]).new_launch is True
    assert only([item("AIM903", attrs=[attr("SessionAppendices", "Repeat")])]).new_launch is False


def test_venue_falls_back_to_the_room_prefix():
    session = only([item("ACT001", attrs=[], room="Various Locations")])
    assert session.times[0].venue == "various-locations"
    assert session.times[0].room == "Various Locations"


def test_markup_in_title_and_abstract_is_removed():
    session = only([item("ARC201", title=" Build  &amp; ship ", abstract="<p>First.</p><p>Second.</p>")])
    assert session.title["en"] == "Build & ship"
    assert session.abstract["en"] == "First. Second."
