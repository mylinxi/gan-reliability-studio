import json
import math
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python render_project_chart.py <spec.json> <output_dir>")

    spec_path = Path(sys.argv[1])
    output_dir = Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)

    try:
      import matplotlib
      matplotlib.use("Agg")
      import matplotlib.pyplot as plt
      from matplotlib.ticker import ScalarFormatter
    except Exception as error:  # pragma: no cover - environment check
      raise SystemExit(f"Missing plotting dependency: {error}") from error

    with spec_path.open("r", encoding="utf-8") as handle:
        spec = json.load(handle)

    plt.rcParams.update(
        {
            "font.family": [
                "Times New Roman",
                "SimSun",
                "Microsoft YaHei",
                "Noto Serif CJK SC",
                "Source Han Serif SC",
                "DejaVu Serif",
                "serif",
            ],
            "axes.titlesize": 15,
            "axes.labelsize": 12,
            "xtick.labelsize": 10,
            "ytick.labelsize": 10,
            "legend.fontsize": 9,
            "figure.facecolor": "white",
            "axes.facecolor": "white",
            "axes.grid": True,
            "grid.alpha": 0.22,
            "grid.linestyle": "--",
            "axes.spines.top": False,
            "axes.spines.right": False,
            "axes.unicode_minus": False,
        }
    )

    figure = build_figure(spec, plt, ScalarFormatter)
    figure.savefig(output_dir / "figure.png", dpi=220, bbox_inches="tight")
    figure.savefig(output_dir / "figure.svg", bbox_inches="tight")
    plt.close(figure)

    manifest = {
        "title": spec.get("title", ""),
        "subtitle": spec.get("subtitle", ""),
        "warnings": spec.get("warnings", []),
    }
    with (output_dir / "manifest.json").open("w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
    return 0


def build_figure(spec, plt, scalar_formatter_cls):
    kind = spec.get("kind")
    if kind == "curve-transfer":
        return render_curve_transfer(spec, plt, scalar_formatter_cls)
    if kind == "static-survival":
        return render_static_survival(spec, plt)
    if kind == "static-trace":
        return render_static_trace(spec, plt, scalar_formatter_cls)
    if kind == "static-trend":
        return render_static_trend(spec, plt, scalar_formatter_cls)
    if kind == "static-distribution":
        return render_static_distribution(spec, plt, scalar_formatter_cls)
    return render_curve_line(spec, plt, scalar_formatter_cls)


def finalize_title(fig, spec):
    fig.suptitle(spec.get("title", ""), x=0.03, y=0.99, ha="left", va="top", fontsize=16, fontweight="bold")
    subtitle = spec.get("subtitle", "")
    if subtitle:
        fig.text(0.03, 0.94, subtitle, ha="left", va="top", fontsize=10, color="#4f6274")


def apply_formatter(axis, formatter_cls):
    formatter = formatter_cls(useMathText=True)
    formatter.set_powerlimits((-3, 3))
    axis.yaxis.set_major_formatter(formatter)


def palette(index):
    colors = [
        "#0e7490",
        "#d97706",
        "#1d4ed8",
        "#15803d",
        "#b91c1c",
        "#7c3aed",
        "#0f766e",
        "#a16207",
        "#475569",
        "#be123c",
    ]
    return colors[index % len(colors)]


def render_curve_line(spec, plt, scalar_formatter_cls):
    fig, ax = plt.subplots(figsize=(9.8, 6.1))
    finalize_title(fig, spec)
    for index, series in enumerate(spec.get("series", [])):
        ax.plot(series.get("x", []), series.get("y", []), linewidth=2.0, color=palette(index), label=series.get("label", f"S{index + 1}"))
    ax.set_xlabel(spec.get("xLabel", ""))
    ax.set_ylabel(spec.get("yLabel", ""))
    apply_formatter(ax, scalar_formatter_cls)
    if spec.get("series"):
        ax.legend(loc="upper left", bbox_to_anchor=(1.02, 1.0), frameon=False, title="Series")
    fig.tight_layout(rect=(0.0, 0.0, 0.84, 0.9))
    return fig


def render_curve_transfer(spec, plt, scalar_formatter_cls):
    fig, axes = plt.subplots(2, 1, figsize=(9.8, 7.4), sharex=True, gridspec_kw={"height_ratios": [2, 1.2]})
    finalize_title(fig, spec)
    top, bottom = axes
    for index, series in enumerate(spec.get("series", [])):
        color = palette(index)
        top.plot(series.get("x", []), series.get("y", []), linewidth=2.0, color=color, label=series.get("label", f"S{index + 1}"))
        bottom.plot(series.get("x", []), series.get("y2", []), linewidth=1.7, color=color)
    top.set_ylabel(spec.get("yLabel", ""))
    bottom.set_ylabel(spec.get("y2Label", ""))
    bottom.set_xlabel(spec.get("xLabel", ""))
    apply_formatter(top, scalar_formatter_cls)
    apply_formatter(bottom, scalar_formatter_cls)
    if spec.get("series"):
        top.legend(loc="upper left", bbox_to_anchor=(1.02, 1.02), frameon=False, title="Sweep")
    fig.tight_layout(rect=(0.0, 0.0, 0.84, 0.9))
    return fig


def render_static_survival(spec, plt):
    fig, ax = plt.subplots(figsize=(9.4, 5.9))
    finalize_title(fig, spec)
    categories = spec.get("categories", [])
    counts = spec.get("values", [])
    ratios = spec.get("values2", [])
    positions = list(range(len(categories)))
    ax.bar(positions, counts, color="#0e7490", alpha=0.85, width=0.58, label="剩余器件数")
    ax.set_ylabel(spec.get("yLabel", ""))
    ax.set_xticks(positions, categories)
    ax.set_xlabel(spec.get("xLabel", ""))
    twin = ax.twinx()
    twin.plot(positions, ratios, color="#d97706", linewidth=2.2, marker="o", label="剩余率")
    twin.set_ylabel(spec.get("y2Label", ""))
    twin.set_ylim(0, max(105, math.ceil(max(ratios or [0]) / 10.0) * 10))
    handles1, labels1 = ax.get_legend_handles_labels()
    handles2, labels2 = twin.get_legend_handles_labels()
    ax.legend(handles1 + handles2, labels1 + labels2, loc="upper left", frameon=False)
    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.9))
    return fig


def render_static_trace(spec, plt, scalar_formatter_cls):
    fig, ax = plt.subplots(figsize=(10.2, 6.3))
    finalize_title(fig, spec)
    categories = []
    for series in spec.get("series", []):
        for item in series.get("categories", []):
            if item not in categories:
                categories.append(item)
    position_map = {label: index for index, label in enumerate(categories)}
    for index, series in enumerate(spec.get("series", [])):
        color = "#b91c1c" if series.get("failed") else palette(index)
        alpha = 0.82 if series.get("failed") else 0.9
        xs = [position_map[label] for label in series.get("categories", [])]
        ax.plot(xs, series.get("values", []), linewidth=1.7, alpha=alpha, color=color, label=series.get("label", f"S{index + 1}"))
    ax.set_xticks(list(position_map.values()), list(position_map.keys()))
    ax.set_xlabel(spec.get("xLabel", ""))
    ax.set_ylabel(spec.get("yLabel", ""))
    apply_formatter(ax, scalar_formatter_cls)
    if spec.get("series"):
        ax.legend(loc="upper left", bbox_to_anchor=(1.02, 1.0), frameon=False, title="Device")
    fig.tight_layout(rect=(0.0, 0.0, 0.84, 0.9))
    return fig


def render_static_trend(spec, plt, scalar_formatter_cls):
    fig, ax = plt.subplots(figsize=(9.4, 5.9))
    finalize_title(fig, spec)
    categories = spec.get("categories", [])
    positions = list(range(len(categories)))
    ax.plot(positions, spec.get("values", []), color="#0e7490", linewidth=2.4, marker="o", label="Median")
    ax.plot(positions, spec.get("values2", []), color="#d97706", linewidth=2.0, marker="s", label="Mean")
    ax.set_xticks(positions, categories)
    ax.set_xlabel(spec.get("xLabel", ""))
    ax.set_ylabel(spec.get("yLabel", ""))
    apply_formatter(ax, scalar_formatter_cls)
    ax.legend(frameon=False, loc="upper left")
    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.9))
    return fig


def render_static_distribution(spec, plt, scalar_formatter_cls):
    fig, ax = plt.subplots(figsize=(10.0, 6.0))
    finalize_title(fig, spec)
    groups = spec.get("groups", [])
    values = [group.get("values", []) for group in groups]
    labels = [group.get("label", "") for group in groups]
    ax.boxplot(
        values,
        labels=labels,
        patch_artist=True,
        medianprops={"color": "#0f172a", "linewidth": 1.8},
        boxprops={"facecolor": "#bfdbfe", "color": "#1d4ed8", "alpha": 0.8},
        whiskerprops={"color": "#1d4ed8"},
        capprops={"color": "#1d4ed8"},
        flierprops={"marker": "o", "markerfacecolor": "#d97706", "markeredgecolor": "#d97706", "markersize": 4, "alpha": 0.55},
    )
    ax.set_xlabel(spec.get("xLabel", ""))
    ax.set_ylabel(spec.get("yLabel", ""))
    apply_formatter(ax, scalar_formatter_cls)
    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.9))
    return fig


if __name__ == "__main__":
    raise SystemExit(main())
