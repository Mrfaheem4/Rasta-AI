import numpy as np
from scipy.stats import t


def meanCi(values):
    """Return the mean and two-sided 95% Student t interval half-width."""
    values = np.asarray(values, dtype=float)
    if values.size == 0:
        return float("nan"), float("nan")
    mean = float(values.mean())
    if values.size == 1:
        return mean, float("nan")
    return mean, float(t.ppf(0.975, values.size - 1) * values.std(ddof=1) / np.sqrt(values.size))
