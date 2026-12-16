import math

import numpy as np
from scipy.stats import t

confidence = 0.95
z95 = 1.96  # normal quantile for the Wilson interval


def tCritical(n: int) -> float:
    """Two-sided 95% Student t value for n samples (n - 1 degrees of freedom)."""
    return float(t.ppf(0.5 + confidence / 2, n - 1))


def meanCi(values) -> tuple[float, float]:
    """Mean and half-width of the 95% t interval; the half-width is 0 for fewer than 2 values."""
    arr = np.asarray(values, dtype=float)
    n = len(arr)
    half = tCritical(n) * arr.std(ddof=1) / math.sqrt(n) if n > 1 else 0.0
    return float(arr.mean()), float(half)


def wilson(successes: int, n: int) -> tuple[float, float]:
    """95% Wilson score interval for a proportion such as a win rate."""
    p = successes / n
    denom = 1 + z95 * z95 / n
    center = (p + z95 * z95 / (2 * n)) / denom
    half = z95 * math.sqrt(p * (1 - p) / n + z95 * z95 / (4 * n * n)) / denom
    return max(center - half, 0.0), min(center + half, 1.0)
