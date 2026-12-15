// The `analyze` tool's methods (commands/agent_mcp.rs): rows from one read-only query in, a JSON
// result out, with a chart spec the chat can draw as is (src/agents/chatChart.ts). Columns are found
// by name, so the agent shapes them in SQL: `AS value`, `AS label`, `AS "group"`, `AS x`, `AS y`.
mod math;

use math::*;
use serde_json::{json, Map, Value};

pub const METHODS: [&str; 7] = ["distribution", "trend", "compare", "correlate", "forecast", "outliers", "streaks"];
/// Fewer rows than this and the result carries a warning.
const SMALL_SAMPLE: usize = 10;
const MAX_GROUPS: usize = 12;
/// The most points a chat chart takes (MAX_POINTS in chatChart.ts).
const CHART_POINTS: usize = 400;
const DEFAULT_WINDOW: u64 = 7;
const DEFAULT_RUNS: u64 = 5000;
const HORIZON_DAYS: usize = 730;
/// Iglewicz–Hoaglin: modified z beyond 3.5 is an outlier.
const OUTLIER_Z: f64 = 3.5;

pub struct Table<'a> {
    pub columns: &'a [String],
    pub rows: &'a [Vec<Value>],
}

impl Table<'_> {
    fn index(&self, name: &str) -> Result<usize, String> {
        self.columns.iter().position(|column| column.eq_ignore_ascii_case(name))
            .ok_or_else(|| format!("The query needs a column named `{name}` (use AS {name}); it returned {:?}", self.columns))
    }

    fn numbers(&self, name: &str) -> Result<Vec<f64>, String> {
        let index = self.index(name)?;
        Ok(self.rows.iter().filter_map(|row| number(&row[index])).collect())
    }

    /// (label, value) rows with a number, in query order.
    fn labelled(&self) -> Result<Vec<(String, f64)>, String> {
        let (label, value) = (self.index("label")?, self.index("value")?);
        Ok(self.rows.iter().filter_map(|row| Some((text(&row[label])?, number(&row[value])?))).collect())
    }
}

/// A daily series with every missing date between its first and last filled in as 0, so a day
/// without records counts as a day without progress. Only for labels that are all plain
/// `YYYY-MM-DD`, in order, one row per day; `options.fill: false` turns it off.
fn fill_days(rows: Vec<(String, f64)>, options: &Map<String, Value>) -> (Vec<(String, f64)>, usize) {
    let is_off = options.get("fill").and_then(Value::as_bool) == Some(false);
    let days: Option<Vec<i64>> = rows.iter().map(|(label, _)| if label.len() == 10 { day_number(label) } else { None }).collect();
    let Some(days) = days.filter(|days| !is_off && days.windows(2).all(|pair| pair[0] < pair[1])) else { return (rows, 0) };
    let Some((&first, &last)) = days.first().zip(days.last()) else { return (rows, 0) };
    let original = rows.len();
    let mut filled = Vec::with_capacity((last - first + 1) as usize);
    let mut next = rows.into_iter().zip(days).peekable();
    for day in first..=last {
        match next.peek() {
            Some((_, row_day)) if *row_day == day => filled.push(next.next().unwrap().0),
            _ => filled.push((date_label(day), 0.0)),
        }
    }
    let added = filled.len() - original;
    (filled, added)
}

fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => n.as_f64().filter(|v| v.is_finite()),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|v| v.is_finite()),
        Value::Bool(b) => Some(f64::from(u8::from(*b))),
        _ => None,
    }
}

fn text(value: &Value) -> Option<String> {
    match value {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        other => Some(other.to_string()),
    }
}

/// Four significant digits: enough to read, short enough to copy into a chart.
fn round(value: f64) -> Value {
    if !value.is_finite() { return Value::Null; }
    if value == 0.0 { return json!(0); }
    let digits = 3 - value.abs().log10().floor() as i32;
    let factor = 10f64.powi(digits.max(0));
    let rounded = (value * factor).round() / factor;
    if rounded.fract() == 0.0 && rounded.abs() < 9e15 { json!(rounded as i64) } else { json!(rounded) }
}

fn need(n: usize, least: usize, what: &str) -> Result<(), String> {
    if n < least { Err(format!("{what} needs at least {least} rows with numbers; the query gave {n}")) } else { Ok(()) }
}

/// `n`, plus a warning when it is small; every result starts from this.
fn base(method: &str, n: usize) -> Map<String, Value> {
    let mut result = Map::new();
    result.insert("method".into(), json!(method));
    result.insert("n".into(), json!(n));
    if n < SMALL_SAMPLE {
        result.insert("warning".into(), json!(format!("Only {n} rows: say this is a hint, not a finding.")));
    }
    result
}

pub fn analyze(method: &str, table: &Table, options: &Map<String, Value>) -> Result<Value, String> {
    let result = match method {
        "distribution" => distribution(table)?,
        "trend" => trend(table, options)?,
        "compare" => compare(table)?,
        "correlate" => correlate(table)?,
        "forecast" => forecast(table, options)?,
        "outliers" => outliers(table, options)?,
        "streaks" => streaks(table, options)?,
        other => return Err(format!("Unknown method `{other}`; use one of {METHODS:?}")),
    };
    Ok(Value::Object(result))
}

/// Notes in the result how many empty days `fill_days` added.
fn note_filled(result: &mut Map<String, Value>, added: usize) {
    if added > 0 { result.insert("filled_days".into(), json!(format!("{added} days without rows were counted as 0"))); }
}

/// 1, 2, 2.5 or 5 × 10ⁿ, the first at least `raw`.
fn nice_step(raw: f64) -> f64 {
    let power = 10f64.powf(raw.log10().floor());
    [1.0, 2.0, 2.5, 5.0, 10.0].iter().map(|m| m * power).find(|step| *step >= raw * (1.0 - 1e-9)).unwrap_or(10.0 * power)
}

/// Histogram bins on round edges (a Freedman–Diaconis width, kept to 6–20 bins, rounded up to a nice step).
fn bins(values: &[f64]) -> Vec<Value> {
    let (low, high) = (quantile(values, 0.0), quantile(values, 1.0));
    if high == low { return vec![json!({"from": round(low), "to": round(high), "count": values.len()})]; }
    let iqr = quantile(values, 0.75) - quantile(values, 0.25);
    let fd = 2.0 * iqr * (values.len() as f64).powf(-1.0 / 3.0);
    let range = high - low;
    let step = nice_step(fd.clamp(range / 20.0, range / 6.0));
    let start = (low / step).floor() * step;
    let count = ((high - start) / step).floor() as usize + 1;
    let mut counts = vec![0usize; count];
    for v in values { counts[(((v - start) / step).floor() as usize).min(count - 1)] += 1; }
    counts.iter().enumerate()
        .map(|(i, c)| json!({"from": round(start + step * i as f64), "to": round(start + step * (i + 1) as f64), "count": c}))
        .collect()
}

fn distribution(table: &Table) -> Result<Map<String, Value>, String> {
    let values = table.numbers("value")?;
    need(values.len(), 2, "distribution")?;
    let mut result = base("distribution", values.len());
    let center = median(&values);
    for (key, value) in [
        ("mean", mean(&values)), ("sd", std_dev(&values)), ("median", center), ("mad", mad(&values)),
        ("min", quantile(&values, 0.0)), ("p10", quantile(&values, 0.1)), ("p25", quantile(&values, 0.25)),
        ("p75", quantile(&values, 0.75)), ("p90", quantile(&values, 0.9)), ("max", quantile(&values, 1.0)),
    ] {
        result.insert(key.into(), round(value));
    }
    let bins = bins(&values);
    result.insert("chart".into(), json!({"type": "histogram", "bins": bins, "marker": {"at": round(center), "text": "median"}}));
    Ok(result)
}

/// x positions: days since the first label when every label is a date, else 0, 1, 2…
fn positions(labels: &[String]) -> (Vec<f64>, bool) {
    let days: Option<Vec<i64>> = labels.iter().map(|label| day_number(label)).collect();
    match days {
        Some(days) if !days.is_empty() => (days.iter().map(|d| (d - days[0]) as f64).collect(), true),
        _ => ((0..labels.len()).map(|i| i as f64).collect(), false),
    }
}

fn trend(table: &Table, options: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let (rows, added) = fill_days(table.labelled()?, options);
    need(rows.len(), 3, "trend")?;
    let window = options.get("window").and_then(Value::as_u64).unwrap_or(DEFAULT_WINDOW).clamp(1, 60) as usize;
    let labels: Vec<String> = rows.iter().map(|(label, _)| label.clone()).collect();
    let values: Vec<f64> = rows.iter().map(|(_, value)| *value).collect();
    let (x, is_dated) = positions(&labels);
    let slope = theil_sen(&x, &values);
    let (_, p) = mann_kendall(&values);
    let mut result = base("trend", values.len());
    note_filled(&mut result, added);
    result.insert(if is_dated { "slope_per_day" } else { "slope_per_step" }.into(), round(slope));
    if is_dated { result.insert("slope_per_week".into(), round(slope * 7.0)); }
    result.insert("mann_kendall_p".into(), round(p));
    let direction = if p >= 0.05 { "no clear trend" } else if slope > 0.0 { "rising" } else { "falling" };
    result.insert("direction".into(), json!(direction));
    result.insert("window".into(), json!(window));
    let start = values.len().saturating_sub(CHART_POINTS);
    let data: Vec<Value> = (start..values.len()).map(|i| {
        let recent = &values[i.saturating_sub(window - 1)..=i];
        json!({"label": labels[i], "value": round(mean(recent)), "low": round(quantile(recent, 0.25)), "high": round(quantile(recent, 0.75)), "raw": round(values[i])})
    }).collect();
    result.insert("chart".into(), json!({"type": "band", "data": data}));
    Ok(result)
}

fn compare(table: &Table) -> Result<Map<String, Value>, String> {
    let (group_column, value_column) = (table.index("group")?, table.index("value")?);
    let mut groups: Vec<(String, Vec<f64>)> = Vec::new();
    for row in table.rows {
        let (Some(name), Some(value)) = (text(&row[group_column]), number(&row[value_column])) else { continue };
        match groups.iter_mut().find(|(existing, _)| *existing == name) {
            Some((_, values)) => values.push(value),
            None => groups.push((name, vec![value])),
        }
    }
    if groups.len() < 2 { return Err("compare needs at least 2 groups in the `group` column".into()); }
    if groups.len() > MAX_GROUPS { return Err(format!("compare takes at most {MAX_GROUPS} groups; the query gave {}", groups.len())); }
    let all: Vec<f64> = groups.iter().flat_map(|(_, values)| values.clone()).collect();
    let mut result = base("compare", groups.iter().map(|(_, values)| values.len()).min().unwrap_or(0));
    result.insert("overall_median".into(), round(median(&all)));
    let summaries: Vec<Value> = groups.iter().map(|(name, values)| {
        let (low, high) = if values.len() >= 3 { bootstrap_median(values) } else { (f64::NAN, f64::NAN) };
        json!({"group": name, "n": values.len(), "median": round(median(values)), "mean": round(mean(values)), "ci_low": round(low), "ci_high": round(high)})
    }).collect();
    result.insert("groups".into(), json!(summaries));
    if let [(first, a), (second, b)] = groups.as_slice() {
        let (low, high) = bootstrap_median_difference(a, b);
        let (_, p) = mann_whitney(a, b);
        result.insert("difference".into(), json!({
            "of": format!("{first} − {second}"), "median_difference": round(median(a) - median(b)),
            "ci_low": round(low), "ci_high": round(high), "mann_whitney_p": round(p),
        }));
    }
    let data: Vec<Value> = summaries.iter().map(|g| json!({"label": g["group"], "value": g["median"], "low": g["ci_low"], "high": g["ci_high"], "n": g["n"]})).collect();
    result.insert("chart".into(), json!({"type": "range", "reference": {"value": round(median(&all)), "text": "all"}, "data": data}));
    Ok(result)
}

fn correlate(table: &Table) -> Result<Map<String, Value>, String> {
    let (x_column, y_column) = (table.index("x")?, table.index("y")?);
    let pairs: Vec<(f64, f64)> = table.rows.iter().filter_map(|row| Some((number(&row[x_column])?, number(&row[y_column])?))).collect();
    need(pairs.len(), 5, "correlate")?;
    let (x, y): (Vec<f64>, Vec<f64>) = pairs.iter().copied().unzip();
    let rho = spearman(&x, &y);
    let mut result = base("correlate", pairs.len());
    result.insert("spearman_rho".into(), round(rho));
    result.insert("pearson_r".into(), round(pearson(&x, &y)));
    if let Some((low, high, p)) = correlation_interval(rho, pairs.len()) {
        result.insert("rho_ci_low".into(), round(low));
        result.insert("rho_ci_high".into(), round(high));
        result.insert("p".into(), round(p));
    }
    let (slope, intercept) = least_squares(&x, &y);
    result.insert("slope".into(), round(slope));
    result.insert("intercept".into(), round(intercept));
    let points: Vec<Value> = pairs.iter().take(CHART_POINTS).map(|(a, b)| json!({"x": round(*a), "y": round(*b)})).collect();
    result.insert("chart".into(), json!({"type": "scatter", "points": points, "trend": true, "stat": format!("ρ {} · n {}", round(rho), pairs.len())}));
    Ok(result)
}

/// Label for `offset` days after the last history label: a date when it is one, else "+3".
fn future_label(last: &str, offset: usize) -> String {
    match day_number(last) {
        Some(day) => date_label(day + offset as i64),
        None => format!("+{offset}"),
    }
}

/// Runs every simulation a day at a time, so each day's spread comes from all runs at once.
/// Returns each run's finish day and, per day, the remaining amount's [median, 7.5th, 92.5th percentile].
fn simulate(throughput: &[f64], remaining: f64, runs: usize) -> (Vec<Option<usize>>, Vec<[f64; 3]>) {
    let mut rng = Rng::new(0x00F0_CA57 ^ throughput.len() as u64);
    let mut left = vec![remaining; runs];
    let mut finish = vec![None; runs];
    let mut days = Vec::new();
    for day in 1..=HORIZON_DAYS {
        for (run, value) in left.iter_mut().enumerate() {
            if *value <= 0.0 { continue; }
            *value -= throughput[rng.below(throughput.len())];
            if *value <= 0.0 { *value = 0.0; finish[run] = Some(day); }
        }
        let mut sorted = left.clone();
        sorted.sort_by(f64::total_cmp);
        days.push([quantile_sorted(&sorted, 0.5), quantile_sorted(&sorted, 0.075), quantile_sorted(&sorted, 0.925)]);
        if sorted[sorted.len() - 1] <= 0.0 { break; }
    }
    (finish, days)
}

/// What was left at the end of each history day, working back from `remaining` today.
fn remaining_history(rows: &[(String, f64)], remaining: f64) -> Vec<Value> {
    let mut left_after = remaining;
    let mut history: Vec<Value> = rows.iter().rev().map(|(label, done)| {
        let point = json!({"label": label, "value": round(left_after)});
        left_after += done.max(0.0);
        point
    }).collect();
    history.reverse();
    history
}

fn forecast(table: &Table, options: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let (rows, added) = fill_days(table.labelled()?, options);
    need(rows.len(), 3, "forecast")?;
    let remaining = options.get("remaining").and_then(Value::as_f64).filter(|r| *r > 0.0)
        .ok_or("forecast needs options.remaining: how much is left (tasks, hours…), above 0")?;
    let runs = options.get("runs").and_then(Value::as_u64).unwrap_or(DEFAULT_RUNS).clamp(500, 20_000) as usize;
    let throughput: Vec<f64> = rows.iter().map(|(_, value)| value.max(0.0)).collect();
    if throughput.iter().all(|v| *v == 0.0) { return Err("No progress on any day in the sample, so there is no pace to forecast from".into()); }
    let (finish, days) = simulate(&throughput, remaining, runs);
    let mut finished: Vec<f64> = finish.iter().map(|day| day.map_or(f64::INFINITY, |d| d as f64)).collect();
    finished.sort_by(f64::total_cmp);
    let last = &rows[rows.len() - 1].0;
    let mut result = base("forecast", rows.len());
    note_filled(&mut result, added);
    result.insert("remaining".into(), round(remaining));
    result.insert("daily_pace_median".into(), round(median(&throughput)));
    for (key, q) in [("p50", 0.5), ("p85", 0.85), ("p95", 0.95)] {
        let day = quantile_sorted(&finished, q);
        let value = if day.is_finite() { json!({"days": day.ceil(), "date": future_label(last, day.ceil() as usize)}) } else { json!(format!("over {HORIZON_DAYS} days")) };
        result.insert(format!("finish_{key}"), value);
    }
    let projection: Vec<Value> = days.iter().enumerate().take(CHART_POINTS / 2)
        .map(|(i, [mid, low, high])| json!({"label": future_label(last, i + 1), "value": round(*mid), "low": round(*low), "high": round(*high)}))
        .collect();
    let history = remaining_history(&rows, remaining);
    let keep = history.len().saturating_sub(CHART_POINTS - projection.len());
    result.insert("chart".into(), json!({"type": "forecast", "data": history[keep..], "projection": projection}));
    Ok(result)
}

fn outliers(table: &Table, options: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let (rows, added) = fill_days(table.labelled()?, options);
    need(rows.len(), 5, "outliers")?;
    let values: Vec<f64> = rows.iter().map(|(_, value)| *value).collect();
    let (center, spread) = (median(&values), mad(&values));
    let mut result = base("outliers", values.len());
    note_filled(&mut result, added);
    result.insert("median".into(), round(center));
    result.insert("mad".into(), round(spread));
    if spread == 0.0 {
        result.insert("note".into(), json!("Most values are identical (MAD 0), so nothing is flagged."));
        result.insert("outliers".into(), json!([]));
        return Ok(result);
    }
    let flagged: Vec<Value> = rows.iter()
        .map(|(label, value)| (label, value, 0.6745 * (value - center) / spread))
        .filter(|(_, _, z)| z.abs() > OUTLIER_Z)
        .map(|(label, value, z)| json!({"label": label, "value": round(*value), "robust_z": round(z)}))
        .collect();
    let worst = flagged.iter().max_by(|a, b| a["robust_z"].as_f64().unwrap_or(0.0).abs().total_cmp(&b["robust_z"].as_f64().unwrap_or(0.0).abs()));
    let note = worst.map(|day| json!({"at": day["label"], "text": "unusual"}));
    let data: Vec<Value> = rows.iter().skip(rows.len().saturating_sub(CHART_POINTS)).map(|(label, value)| json!({"label": label, "value": round(*value)})).collect();
    result.insert("outliers".into(), json!(flagged));
    result.insert("chart".into(), json!({"type": "time", "data": data, "note": note}));
    Ok(result)
}

fn streaks(table: &Table, options: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let (rows, added) = fill_days(table.labelled()?, options);
    need(rows.len(), 2, "streaks")?;
    let done: Vec<bool> = rows.iter().map(|(_, value)| *value > 0.0).collect();
    let mut runs = Vec::new();
    let mut current = 0;
    for &is_done in &done {
        if is_done { current += 1; } else if current > 0 { runs.push(current); current = 0; }
    }
    if current > 0 { runs.push(current); }
    let rate = |after: bool| {
        let next: Vec<bool> = done.windows(2).filter(|pair| pair[0] == after).map(|pair| pair[1]).collect();
        if next.is_empty() { Value::Null } else { round(next.iter().filter(|d| **d).count() as f64 / next.len() as f64) }
    };
    let mut result = base("streaks", done.len());
    note_filled(&mut result, added);
    result.insert("completion_rate".into(), round(done.iter().filter(|d| **d).count() as f64 / done.len() as f64));
    result.insert("current_streak".into(), json!(done.iter().rev().take_while(|d| **d).count()));
    result.insert("longest_streak".into(), json!(runs.iter().max().copied().unwrap_or(0)));
    result.insert("mean_streak".into(), if runs.is_empty() { json!(0) } else { round(runs.iter().sum::<usize>() as f64 / runs.len() as f64) });
    result.insert("lapses".into(), json!(done.windows(2).filter(|pair| pair[0] && !pair[1]).count()));
    result.insert("p_done_after_done".into(), rate(true));
    result.insert("p_done_after_miss".into(), rate(false));
    if rows.iter().all(|(label, _)| day_number(label).is_some()) {
        let data: Vec<Value> = rows.iter().zip(&done).skip(rows.len().saturating_sub(CHART_POINTS))
            .map(|((label, _), is_done)| json!({"label": &label[..10], "value": u8::from(*is_done)}))
            .collect();
        result.insert("chart".into(), json!({"type": "calendar", "data": data}));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(method: &str, columns: &[&str], rows: Vec<Vec<Value>>, options: Value) -> Result<Value, String> {
        let columns: Vec<String> = columns.iter().map(|c| c.to_string()).collect();
        analyze(method, &Table { columns: &columns, rows: &rows }, options.as_object().unwrap())
    }

    fn daily(values: &[f64]) -> Vec<Vec<Value>> {
        values.iter().enumerate().map(|(i, v)| vec![json!(date_label(20_000 + i as i64)), json!(v)]).collect()
    }

    #[test]
    fn missing_column_names_what_to_alias() {
        let error = run("distribution", &["minutes"], vec![vec![json!(1)]], json!({})).unwrap_err();
        assert!(error.contains("AS value"), "{error}");
        assert!(run("nope", &["value"], vec![], json!({})).unwrap_err().contains("Unknown method"));
    }

    #[test]
    fn distribution_summarizes_and_bins() {
        let rows = (1..=50).map(|i| vec![json!(i)]).collect();
        let result = run("distribution", &["value"], rows, json!({})).unwrap();
        assert_eq!(result["median"], json!(25.5));
        let bins = result["chart"]["bins"].as_array().unwrap();
        let total: u64 = bins.iter().map(|b| b["count"].as_u64().unwrap()).sum();
        assert_eq!(total, 50);
        assert!((6..=20).contains(&bins.len()), "{} bins", bins.len());
        let step = bins[0]["to"].as_f64().unwrap() - bins[0]["from"].as_f64().unwrap();
        assert!([1.0, 2.0, 2.5, 5.0, 10.0, 20.0].contains(&step), "step {step}");
        assert!(result.get("warning").is_none());
    }

    #[test]
    fn trend_finds_a_weekly_rise_in_dated_rows() {
        let values: Vec<f64> = (0..28).map(|i| 2.0 + 0.1 * f64::from(i) + if i % 2 == 0 { 0.3 } else { -0.3 }).collect();
        let result = run("trend", &["label", "value"], daily(&values), json!({"window": 7})).unwrap();
        assert_eq!(result["direction"], json!("rising"));
        assert!((result["slope_per_week"].as_f64().unwrap() - 0.7).abs() < 0.1);
        assert_eq!(result["chart"]["data"].as_array().unwrap().len(), 28);
    }

    #[test]
    fn compare_reports_two_groups_with_a_difference() {
        let mut rows = Vec::new();
        for i in 0..20 { rows.push(vec![json!("lab"), json!(50 + i % 7)]); rows.push(vec![json!("desk"), json!(30 + i % 7)]); }
        let result = run("compare", &["group", "value"], rows, json!({})).unwrap();
        assert_eq!(result["groups"].as_array().unwrap().len(), 2);
        assert!(result["difference"]["median_difference"].as_f64().unwrap() > 15.0);
        assert!(result["difference"]["mann_whitney_p"].as_f64().unwrap() < 0.001);
        assert_eq!(result["chart"]["type"], json!("range"));
    }

    #[test]
    fn correlate_sees_a_monotone_link() {
        let rows = (0..20).map(|i| vec![json!(i), json!(i * i)]).collect();
        let result = run("correlate", &["x", "y"], rows, json!({})).unwrap();
        assert_eq!(result["spearman_rho"], json!(1));
        assert_eq!(result["chart"]["trend"], json!(true));
    }

    #[test]
    fn forecast_finishes_when_the_pace_says() {
        let result = run("forecast", &["label", "value"], daily(&[2.0; 10]), json!({"remaining": 10})).unwrap();
        assert_eq!(result["finish_p50"]["days"], json!(5.0));
        assert_eq!(result["finish_p95"]["date"], json!(date_label(20_009 + 5)));
        let history = result["chart"]["data"].as_array().unwrap();
        assert_eq!(history.last().unwrap()["value"], json!(10));
        assert_eq!(history[0]["value"], json!(28));
        assert!(run("forecast", &["label", "value"], daily(&[0.0; 5]), json!({"remaining": 3})).is_err());
        assert!(run("forecast", &["label", "value"], daily(&[1.0; 5]), json!({})).is_err());
    }

    #[test]
    fn outliers_flags_only_the_wild_day() {
        let values = [5.0, 6.0, 5.5, 6.5, 5.0, 6.0, 5.5, 40.0];
        let result = run("outliers", &["label", "value"], daily(&values), json!({})).unwrap();
        let flagged = result["outliers"].as_array().unwrap();
        assert_eq!(flagged.len(), 1);
        assert_eq!(flagged[0]["value"], json!(40));
        assert_eq!(result["chart"]["note"]["at"], flagged[0]["label"]);
    }

    #[test]
    fn streaks_count_runs_and_recovery() {
        let result = run("streaks", &["label", "value"], daily(&[1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 1.0]), json!({})).unwrap();
        assert_eq!(result["current_streak"], json!(1));
        assert_eq!(result["longest_streak"], json!(3));
        assert_eq!(result["lapses"], json!(2));
        assert_eq!(result["p_done_after_miss"], json!(0.6667));
        assert!(result["warning"].is_string());
        assert_eq!(result["chart"]["type"], json!("calendar"));
        assert_eq!(result["chart"]["data"][2]["value"], json!(0));
    }

    #[test]
    fn streaks_count_missing_days_as_misses() {
        // Only the days with a run come back from SQL; the gaps between them are misses.
        let rows = vec![vec![json!("2026-10-01"), json!(1)], vec![json!("2026-10-02"), json!(1)], vec![json!("2026-10-05"), json!(1)]];
        let result = run("streaks", &["label", "value"], rows, json!({})).unwrap();
        assert_eq!(result["n"], json!(5));
        assert_eq!(result["longest_streak"], json!(2));
        assert_eq!(result["lapses"], json!(1));
        assert!(result["filled_days"].as_str().unwrap().starts_with("2 days"));
        let unfilled = run("streaks", &["label", "value"], vec![vec![json!("2026-10-01"), json!(1)], vec![json!("2026-10-05"), json!(1)]], json!({"fill": false})).unwrap();
        assert_eq!(unfilled["longest_streak"], json!(2));
    }

    #[test]
    fn histogram_edges_are_round_for_minutes() {
        let rows = (0..119).map(|i| vec![json!(20.0 + f64::from(i) * 4.7)]).collect();
        let result = run("distribution", &["value"], rows, json!({})).unwrap();
        for bin in result["chart"]["bins"].as_array().unwrap() {
            let from = bin["from"].as_f64().unwrap();
            assert_eq!(from, from.round(), "edge {from}");
        }
    }

    #[test]
    fn round_keeps_four_significant_digits() {
        assert_eq!(round(0.034_567), json!(0.03457));
        assert_eq!(round(1234.567), json!(1235));
        assert_eq!(round(f64::NAN), Value::Null);
    }
}
