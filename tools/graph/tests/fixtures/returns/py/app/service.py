from .models import make_ledger, maybe_ledger


def run():
    ledger = make_ledger()
    return ledger.save_all()


def run_maybe():
    ledger = maybe_ledger()
    return ledger.save_all()
