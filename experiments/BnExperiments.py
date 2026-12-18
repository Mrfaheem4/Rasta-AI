from itertools import product

import matplotlib.pyplot as plt
from pgmpy.inference import VariableElimination

from experiments.SamplingExperiments import samplingStudy
from experiments.Stamp import printTable, readCsv, saveFigure, writeCsv
from risk.BayesNet import buildModel, estimateCpts, parentAssignments, parents, states

queries = (
    ("Delay given rain and rush hour", "delay", "True", {"weather": "rain", "rushHour": "True"}),
    ("Delay given sensor outage", "delay", "True", {"sensorOutage": "True"}),
    (
        "High congestion given public event and clear weather",
        "congestion",
        "high",
        {"publicEvent": "True", "weather": "clear"},
    ),
    ("Public event given high congestion", "publicEvent", "True", {"congestion": "high"}),
    (
        "Public event given high congestion and rush hour",
        "publicEvent",
        "True",
        {"congestion": "high", "rushHour": "True"},
    ),
)


def plotNetwork():
    positions = {
        "weather": (0, 2),
        "rushHour": (1.5, 2),
        "publicEvent": (3, 2),
        "congestion": (1.5, 1),
        "sensorOutage": (3, 1),
        "delay": (1.5, 0),
    }
    labels = {
        "weather": "Weather",
        "rushHour": "Rush hour",
        "publicEvent": "Public event",
        "congestion": "Congestion",
        "sensorOutage": "Sensor outage",
        "delay": "Delay",
    }
    fig, ax = plt.subplots(figsize=(8, 4))
    for node, incoming in parents.items():
        for parent in incoming:
            ax.annotate(
                "",
                xy=positions[node],
                xytext=positions[parent],
                arrowprops={"arrowstyle": "->", "color": "#304957", "shrinkA": 20, "shrinkB": 22},
            )
    for node, (x, y) in positions.items():
        ax.text(
            x,
            y,
            labels[node],
            ha="center",
            va="center",
            bbox={"boxstyle": "round,pad=0.45", "facecolor": "#e4f3ee", "edgecolor": "#304957"},
        )
    ax.set(xlim=(-0.6, 3.6), ylim=(-0.45, 2.45), title="Delivery delay Bayesian network")
    ax.set_axis_off()
    saveFigure(fig, "bayes_net.png")
    plt.close(fig)


def main():
    header, csvRows = readCsv("bn_runs.csv")
    cpts = estimateCpts(dict(zip(header, row, strict=True)) for row in csvRows)
    inference = VariableElimination(buildModel(cpts))

    cptHeader = ["variable", "parentValues", "state", "probability"]
    cptRows = []
    for node, table in cpts.items():
        rows = []
        for parentColumn, stateIndex in product(range(table.shape[1]), range(table.shape[0])):
            values = parentAssignments(node)[parentColumn]
            evidence = ", ".join(f"{name}={value}" for name, value in zip(parents[node], values, strict=True))
            rows.append(
                (node, evidence or "—", states[node][stateIndex], float(table[stateIndex, parentColumn]))
            )
        printTable(f"CPT for {node}", cptHeader, rows)
        cptRows.extend(rows)
    writeCsv("bn_cpts.csv", cptHeader, cptRows)

    results = [
        (
            label,
            float(inference.query([node], evidence=evidence, show_progress=False).get_value(**{node: value})),
        )
        for label, node, value, evidence in queries
    ]
    drop = results[-2][1] - results[-1][1]
    results.append(("Explaining-away difference", drop))
    queryHeader = ["query", "probability"]
    printTable("Exact Bayesian queries", queryHeader, results)
    writeCsv("bn_queries.csv", queryHeader, results)
    plotNetwork()
    network = {"parents": parents, "states": states, "cpts": cpts}
    samplingStudy(network, queries, [probability for _, probability in results[: len(queries)]])


if __name__ == "__main__":
    main()
