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


def wilson(successes: int, n: int) -> tuple[float, float]:
    """Two-sided 95% Wilson score interval for a binomial proportion."""
    if not 0 <= successes <= n or n < 1:
        raise ValueError("Wilson interval requires 0 <= successes <= n and n > 0")
    z95 = 1.96
    p = successes / n
    denom = 1 + z95 * z95 / n
    center = (p + z95 * z95 / (2 * n)) / denom
    half = z95 * np.sqrt(p * (1 - p) / n + z95 * z95 / (4 * n * n)) / denom
    return max(center - half, 0.0), min(center + half, 1.0)
