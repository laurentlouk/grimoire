from typing import Optional


class Ledger:
    def save_all(self):
        return True


class Journal:
    def save_all(self):
        return False


def make_ledger() -> Ledger:
    return Ledger()


def maybe_ledger() -> Optional[Ledger]:
    return None
