class ReinventError(Exception):
    """Base class for errors this package raises on purpose."""


class ConfigError(ReinventError):
    """A required setting or secret is missing."""


class CollectError(ReinventError):
    """An upstream source answered in a way the collector cannot use."""


class GenerateError(ReinventError):
    """A model call failed or its answer cannot be used."""
