"""Shared schedule constants — dependency types, date constraints (Sprint 2)."""

DEPENDENCY_TYPES = ('FS', 'SS', 'FF', 'SF')

DEPENDENCY_TYPE_CHOICES = [
    ('FS', 'Finish-to-Start'),
    ('SS', 'Start-to-Start'),
    ('FF', 'Finish-to-Finish'),
    ('SF', 'Start-to-Finish'),
]

# ASAP = default (no hard date). ALAP stored for forward-compat; treated as ASAP in Sprint 2.
CONSTRAINT_TYPES = ('ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT')

CONSTRAINT_TYPE_CHOICES = [
    ('ASAP', 'As Soon As Possible'),
    ('ALAP', 'As Late As Possible'),
    ('MSO', 'Must Start On'),
    ('MFO', 'Must Finish On'),
    ('SNET', 'Start No Earlier Than'),
    ('SNLT', 'Start No Later Than'),
    ('FNET', 'Finish No Earlier Than'),
    ('FNLT', 'Finish No Later Than'),
]

HARD_DATE_CONSTRAINTS = frozenset({'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'})
