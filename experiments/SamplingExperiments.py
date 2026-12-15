import math

import matplotlib.pyplot as plt
import numpy as np

from algo.RejectionSampling import rejectionSample
from experiments.Stamp import printTable, saveFigure, writeCsv
from experiments.Stats import meanCi

sampleSizes = (1_000, 10_000, 100_000)
seedCount = 10


def samplingStudy(network, queries, exactValues):
    header = [
        "query",
        "samples",
        "exact",
        "estimate",
        "absError",
        "errorCi95",
        "accepted",
        "seconds",
        "validSeeds",
    ]
    rows = []
    fig, ax = plt.subplots(figsize=(8, 4.8), layout="constrained")
    for (label, node, value, evidence), exact in zip(queries, exactValues, strict=True):
        means, intervals = [], []
        for n in sampleSizes:
            runs = [
                rejectionSample(network, (node, value), evidence, n, np.random.default_rng(seed))
                for seed in range(seedCount)
            ]
            estimates, accepted, seconds = zip(*runs, strict=True)
            valid = [estimate for estimate in estimates if math.isfinite(estimate)]
            estimate, _ = meanCi(valid)
            error, interval = meanCi([abs(estimate - exact) for estimate in valid])
            rows.append(
                (
                    label,
                    n,
                    exact,
                    estimate,
                    error,
                    interval,
                    float(np.mean(accepted)),
                    float(np.mean(seconds)),
                    len(valid),
                )
            )
            means.append(error)
            intervals.append(interval)
        lower = [min(mean, interval) for mean, interval in zip(means, intervals, strict=True)]
        ax.errorbar(sampleSizes, means, yerr=[lower, intervals], marker="o", capsize=3, label=label)
    ax.set(
        xscale="log",
        xlabel="Prior draws per seed",
        ylabel="Mean absolute probability error",
        title="Rejection sampling compared with exact Bayesian inference",
    )
    ax.legend(fontsize=7)
    fig.get_layout_engine().set(rect=(0, 0.05, 1, 0.95))
    saveFigure(fig, "bn_sampling_error.png")
    plt.close(fig)
    printTable("Rejection sampling over 10 seeds", header, rows)
    writeCsv("bn_sampling.csv", header, rows)
