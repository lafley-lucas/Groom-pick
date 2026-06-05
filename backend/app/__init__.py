"""NewLook service backend (STAGE 2).

The vision engine is consumed as a blackbox: only ``newlook_engine.analyze_selfie``
plus its documented error contract are imported. The engine package is NEVER modified
from here.
"""
