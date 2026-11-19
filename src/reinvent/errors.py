class ReinventError(Exception):
    """Base class for errors this package raises on purpose."""


class ConfigError(ReinventError):
    """A required setting or secret is missing."""


class CollectError(ReinventError):
    """An upstream source answered in a way the collector cannot use."""


class NothingYet(CollectError):
    """The source has no data for this period yet; not a failure of the source."""


class NoVideoYet(NothingYet):
    """The event's playlists exist but hold no video yet."""


class GenerateError(ReinventError):
    """A model call failed or its answer cannot be used."""

    def __init__(self, message: str, usage=None, answer=None) -> None:
        super().__init__(message)
        self.usage = usage  # tokens spent on an answer that was thrown away, if known
        self.answer = answer  # that answer, when there was one: kept for diagnosis
