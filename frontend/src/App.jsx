import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle,
  Database,
  FileSpreadsheet,
  FileUp,
  Home,
  LayoutDashboard,
  PieChart,
  Table,
  TrendingUp,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { analyzeCSV, requestRealtimePrediction } from './api';
import './index.css';

const CHART_COLORS = ['#00f2fe', '#4facfe', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];

function App() {
  const [activeTab, setActiveTab] = useState('upload');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [simDate, setSimDate] = useState('2024-06-15');
  const [simTemp, setSimTemp] = useState(35);
  const [simHum, setSimHum] = useState(65);
  const [simResult, setSimResult] = useState(null);

  const [csvAnalysis, setCsvAnalysis] = useState(null);
  const [csvLoading, setCsvLoading] = useState(false);
  const [csvDragActive, setCsvDragActive] = useState(false);
  const [selectedDistCol, setSelectedDistCol] = useState('');
  const [selectedTimeSeriesCols, setSelectedTimeSeriesCols] = useState([]);
  const csvInputRef = useRef(null);

  const [dashboardPeriod, setDashboardPeriod] = useState('day'); // 'day' | 'week' | 'month' | 'year'

  // ── Dashboard aggregation ────────────────────────────────────────────────
  const dashboardData = useMemo(() => {
    if (!csvAnalysis?.time_series?.length) return null;

    const series = csvAnalysis.time_series;
    const numCols = csvAnalysis.numeric_columns;
    if (!numCols.length) return null;

    // Parse datetime strings into Date objects once
    const parsed = series.map((row) => ({
      ...row,
      _date: new Date(row.datetime),
    }));

    const aggregate = (keyFn, labelFn) => {
      const buckets = {};
      parsed.forEach((row) => {
        const k = keyFn(row._date);
        if (!buckets[k]) buckets[k] = { _key: k, _label: labelFn(row._date), _count: 0 };
        numCols.forEach((col) => {
          buckets[k][col] = (buckets[k][col] || 0) + (parseFloat(row[col]) || 0);
        });
        buckets[k]._count += 1;
      });
      return Object.values(buckets)
        .sort((a, b) => a._key.localeCompare(b._key))
        .map((b) => {
          const out = { label: b._label };
          numCols.forEach((col) => { out[col] = parseFloat((b[col] / b._count).toFixed(2)); });
          return out;
        });
    };

    const pad = (n) => String(n).padStart(2, '0');

    const dayData = aggregate(
      (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}`,
      (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:00`,
    );

    const weekData = aggregate(
      (d) => {
        const start = new Date(d);
        start.setHours(0, 0, 0, 0);
        start.setDate(d.getDate() - d.getDay());
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        return start.toISOString().slice(0, 10);
      },
      (d) => {
        const start = new Date(d);
        start.setHours(0, 0, 0, 0);
        start.setDate(d.getDate() - d.getDay());
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        return `${pad(start.getDate())}/${pad(start.getMonth() + 1)} – ${pad(end.getDate())}/${pad(end.getMonth() + 1)}`;
      },
    );

    const monthData = aggregate(
      (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`,
      (d) => d.toLocaleString('default', { month: 'short', year: 'numeric' }),
    );

    const yearData = aggregate(
      (d) => `${d.getFullYear()}`,
      (d) => `${d.getFullYear()}`,
    );

    return { dayData, weekData, monthData, yearData };
  }, [csvAnalysis]);

  const selectedSummary = useMemo(() => {
    if (!csvAnalysis?.numeric_columns?.length) return [];
    return csvAnalysis.numeric_columns.slice(0, 4).map((column) => ({
      column,
      ...csvAnalysis.summary[column],
    }));
  }, [csvAnalysis]);

  const primaryNumericColumn = csvAnalysis?.numeric_columns?.[0] || '';

  const handleCsvUpload = async (file) => {
    if (!file || !file.name.toLowerCase().endsWith('.csv')) {
      setError('Please upload a valid .csv file');
      return;
    }

    setCsvLoading(true);
    setError('');
    try {
      const result = await analyzeCSV(file);
      setCsvAnalysis(result);
      if (result.numeric_columns?.length > 0) {
        setSelectedDistCol(result.numeric_columns[0]);
        setSelectedTimeSeriesCols([result.numeric_columns[0]]);
      }
      setActiveTab('overview');
    } catch (err) {
      setError('CSV analysis failed: ' + (err.response?.data?.detail || err.message));
    } finally {
      setCsvLoading(false);
    }
  };

  const resetUploadedData = () => {
    setCsvAnalysis(null);
    setSelectedDistCol('');
    setSelectedTimeSeriesCols([]);
    setActiveTab('upload');
    setError('');
    if (csvInputRef.current) csvInputRef.current.value = '';
  };

  const handleCsvDrop = useCallback((e) => {
    e.preventDefault();
    setCsvDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleCsvUpload(file);
  }, []);

  const handleCsvDragOver = useCallback((e) => {
    e.preventDefault();
    setCsvDragActive(true);
  }, []);

  const handleCsvDragLeave = useCallback((e) => {
    e.preventDefault();
    setCsvDragActive(false);
  }, []);

  const handleSimulate = async () => {
    setLoading(true);
    setError('');
    try {
      const dateObj = new Date(simDate);
      const payload = [];
      const adjustedDay = (dateObj.getDay() + 6) % 7;
      const dayOfYear = Math.floor((dateObj - new Date(dateObj.getFullYear(), 0, 0)) / 1000 / 60 / 60 / 24);
      const isWeekend = adjustedDay >= 5 ? 1 : 0;

      for (let i = 0; i < 24; i += 1) {
        const tempVar = simTemp - (5 * Math.cos((2 * Math.PI * (i - 4)) / 24));
        const humVar = Math.min(100, Math.max(20, simHum + (10 * Math.cos((2 * Math.PI * i) / 24))));

        payload.push({
          Hour: i,
          DayOfWeek: adjustedDay,
          DayOfYear: dayOfYear,
          IsWeekend: isWeekend,
          Temperature_C: parseFloat(tempVar.toFixed(1)),
          Humidity_percent: parseFloat(humVar.toFixed(1)),
        });
      }

      const data = await requestRealtimePrediction(payload);
      setSimResult({
        predictions: data.predictions,
        weather: payload,
      });
    } catch (err) {
      setError('Failed to simulate: ' + (err.response?.data?.detail || err.message));
    } finally {
      setLoading(false);
    }
  };

  const renderUpload = () => (
    <div className="animate-fade-in delay-100 upload-first-layout">
      <div className="glass-panel upload-intro-panel">
        <h2 className="flex-row"><Upload size={24} /> Upload Data to Begin</h2>
        <p>
          Start by adding a CSV file. The app will analyze the uploaded dataset and build the charts,
          statistics, distributions, correlations, and preview tables from that file.
        </p>
      </div>

      <div
        className={`csv-upload-zone ${csvDragActive ? 'drag-active' : ''}`}
        onDrop={handleCsvDrop}
        onDragOver={handleCsvDragOver}
        onDragLeave={handleCsvDragLeave}
        onClick={() => csvInputRef.current?.click()}
        id="csv-upload-zone"
      >
        <input
          ref={csvInputRef}
          type="file"
          accept=".csv"
          style={{ display: 'none' }}
          onChange={(e) => e.target.files?.[0] && handleCsvUpload(e.target.files[0])}
          id="csv-file-input"
        />
        <div className="csv-upload-icon">
          <FileUp size={56} strokeWidth={1.5} />
        </div>
        <h3>{csvLoading ? 'Analyzing your data...' : 'Drop your CSV file here'}</h3>
        <p>{csvLoading ? 'Please wait while the dashboard is prepared' : 'or click to browse files'}</p>
        {csvLoading && <div className="csv-upload-spinner" />}
      </div>
    </div>
  );

  const renderFileBar = () => csvAnalysis && (
    <div className="csv-file-bar">
      <div className="flex-row">
        <FileSpreadsheet size={20} />
        <strong>{csvAnalysis.filename}</strong>
        <span className="badge success">{csvAnalysis.rows.toLocaleString()} rows</span>
        <span className="badge success">{csvAnalysis.columns.length} columns</span>
        {csvAnalysis.datetime_column && (
          <span className="badge info-badge">Time series: {csvAnalysis.datetime_column}</span>
        )}
      </div>
      <button className="csv-clear-btn" onClick={resetUploadedData} id="csv-clear-btn">
        <X size={16} /> New File
      </button>
    </div>
  );

  const renderOverview = () => (
    <div className="animate-fade-in delay-100">
      <h2 className="flex-row"><Home size={24} /> Uploaded Data Overview</h2>
      {renderFileBar()}

      <div className="grid-3" style={{ marginTop: '24px' }}>
        <div className="metric-card">
          <span className="metric-label">Rows Analyzed</span>
          <span className="metric-value">{csvAnalysis.rows.toLocaleString()}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Columns Found</span>
          <span className="metric-value">{csvAnalysis.columns.length}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Numeric Columns</span>
          <span className="metric-value">{csvAnalysis.numeric_columns.length}</span>
        </div>
      </div>

      <div className="glass-panel" style={{ marginTop: '24px' }}>
        <h3 className="flex-row"><BarChart3 size={20} /> Key Column Statistics</h3>
        <div className="csv-stats-grid">
          {selectedSummary.map((s) => (
            <div key={s.column} className="csv-stat-card">
              <div className="csv-stat-header">{s.column}</div>
              <div className="csv-stat-body">
                <div className="csv-stat-row"><span>Mean</span><span>{s.mean}</span></div>
                <div className="csv-stat-row"><span>Median</span><span>{s.median}</span></div>
                <div className="csv-stat-row"><span>Min</span><span>{s.min}</span></div>
                <div className="csv-stat-row"><span>Max</span><span>{s.max}</span></div>
                <div className="csv-stat-row"><span>Missing</span><span>{s.missing}</span></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {csvAnalysis.time_series.length > 0 && primaryNumericColumn && (
        <div className="glass-panel" style={{ marginTop: '24px' }}>
          <h3 className="flex-row"><TrendingUp size={20} /> Primary Trend</h3>
          <div style={{ height: '350px', marginTop: '16px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={csvAnalysis.time_series}>
                <defs>
                  <linearGradient id="uploadedPrimaryTrend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.75} />
                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="datetime" stroke="#94a3b8" tick={{ fontSize: 11 }} tickFormatter={(v) => new Date(v).toLocaleDateString([], { month: 'short', day: 'numeric' })} />
                <YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ backgroundColor: 'rgba(15,23,42,0.95)', border: 'none', borderRadius: '8px' }} labelFormatter={(v) => new Date(v).toLocaleString()} />
                <Area type="monotone" dataKey={primaryNumericColumn} stroke="var(--primary)" fill="url(#uploadedPrimaryTrend)" name={primaryNumericColumn} connectNulls />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );

  const renderTrends = () => (
    <div className="animate-fade-in delay-100">
      <h2 className="flex-row"><TrendingUp size={24} /> Time Series Analysis</h2>
      {renderFileBar()}

      {csvAnalysis.time_series.length === 0 ? (
        <div className="glass-panel" style={{ marginTop: '24px' }}>
          <p>No datetime column was detected, so trend charts are unavailable for this CSV.</p>
        </div>
      ) : (
        <div className="glass-panel" style={{ marginTop: '24px' }}>
          <div className="csv-section-header">
            <h3 className="flex-row"><Activity size={20} /> Trend Lines</h3>
            <div className="csv-col-toggles">
              {csvAnalysis.numeric_columns.map((col, idx) => (
                <button
                  key={col}
                  className={`csv-col-toggle ${selectedTimeSeriesCols.includes(col) ? 'active' : ''}`}
                  style={{ '--toggle-color': CHART_COLORS[idx % CHART_COLORS.length] }}
                  onClick={() => {
                    setSelectedTimeSeriesCols((prev) => (
                      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
                    ));
                  }}
                >
                  {col}
                </button>
              ))}
            </div>
          </div>
          <div style={{ height: '430px', marginTop: '16px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={csvAnalysis.time_series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="datetime" stroke="#94a3b8" tick={{ fontSize: 11 }} tickFormatter={(v) => new Date(v).toLocaleDateString([], { month: 'short', day: 'numeric' })} />
                <YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ backgroundColor: 'rgba(15,23,42,0.95)', border: 'none', borderRadius: '8px' }} labelFormatter={(v) => new Date(v).toLocaleString()} />
                <Legend />
                {selectedTimeSeriesCols.map((col) => (
                  <Line
                    key={col}
                    type="monotone"
                    dataKey={col}
                    stroke={CHART_COLORS[csvAnalysis.numeric_columns.indexOf(col) % CHART_COLORS.length]}
                    strokeWidth={2}
                    dot={false}
                    name={col}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );

  const renderDistributions = () => (
    <div className="animate-fade-in delay-100">
      <h2 className="flex-row"><PieChart size={24} /> Distributions</h2>
      {renderFileBar()}

      <div className="glass-panel" style={{ marginTop: '24px' }}>
        <div className="csv-section-header">
          <h3 className="flex-row"><BarChart3 size={20} /> Histogram</h3>
          <select className="input-field compact-select" value={selectedDistCol} onChange={(e) => setSelectedDistCol(e.target.value)} id="distribution-column-select">
            {csvAnalysis.numeric_columns.map((col) => (
              <option key={col} value={col}>{col}</option>
            ))}
          </select>
        </div>
        {csvAnalysis.distributions[selectedDistCol] && (
          <div style={{ height: '430px', marginTop: '16px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={csvAnalysis.distributions[selectedDistCol]}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="bin_start" stroke="#94a3b8" tick={{ fontSize: 10 }} tickFormatter={(v) => Number(v).toFixed(0)} />
                <YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ backgroundColor: 'rgba(15,23,42,0.95)', border: 'none', borderRadius: '8px' }} formatter={(value) => [value, 'Count']} />
                <Bar dataKey="count" name="Frequency" radius={[4, 4, 0, 0]}>
                  {csvAnalysis.distributions[selectedDistCol].map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} fillOpacity={0.85} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );

  const renderCorrelation = () => (
    <div className="animate-fade-in delay-100">
      <h2 className="flex-row"><Database size={24} /> Correlation Matrix</h2>
      {renderFileBar()}

      <div className="glass-panel" style={{ marginTop: '24px' }}>
        {Object.keys(csvAnalysis.correlation).length === 0 ? (
          <p>At least two numeric columns are needed for correlation analysis.</p>
        ) : (
          <div className="csv-corr-table-wrapper">
            <table className="csv-corr-table">
              <thead>
                <tr>
                  <th></th>
                  {csvAnalysis.numeric_columns.map((col) => <th key={col}>{col.length > 12 ? `${col.slice(0, 10)}...` : col}</th>)}
                </tr>
              </thead>
              <tbody>
                {csvAnalysis.numeric_columns.map((row) => (
                  <tr key={row}>
                    <td className="csv-corr-label">{row.length > 12 ? `${row.slice(0, 10)}...` : row}</td>
                    {csvAnalysis.numeric_columns.map((col) => {
                      const val = csvAnalysis.correlation[row]?.[col] ?? 0;
                      const absVal = Math.abs(val);
                      const hue = val > 0 ? 170 : 0;
                      return (
                        <td
                          key={col}
                          style={{
                            background: `hsla(${hue}, 80%, 50%, ${absVal * 0.7})`,
                            color: absVal > 0.5 ? '#fff' : 'var(--text-muted)',
                            fontWeight: absVal > 0.7 ? 600 : 400,
                          }}
                          title={`${row} to ${col}: ${val}`}
                        >
                          {val.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  const renderPreview = () => (
    <div className="animate-fade-in delay-100">
      <h2 className="flex-row"><Table size={24} /> Data Preview</h2>
      {renderFileBar()}

      <div className="glass-panel" style={{ marginTop: '24px' }}>
        <h3>First 20 Rows</h3>
        <div className="csv-preview-wrapper" style={{ marginTop: '16px' }}>
          <table className="csv-preview-table">
            <thead>
              <tr>
                {csvAnalysis.columns.map((col) => <th key={col}>{col}</th>)}
              </tr>
            </thead>
            <tbody>
              {csvAnalysis.preview.map((row, idx) => (
                <tr key={idx}>
                  {csvAnalysis.columns.map((col) => (
                    <td key={col}>{row[col] !== undefined && row[col] !== '' ? String(row[col]).slice(0, 30) : '-'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  const renderSimulator = () => {
    const chartData = simResult ? simResult.predictions.map((p, idx) => ({
      hour: `${p.Hour}:00`,
      consumption: p.Predicted_Consumption_kWh,
      temperature: simResult.weather[idx].Temperature_C,
    })) : [];

    const maxLimit = 1500;
    const overloads = chartData.filter((d) => d.consumption > maxLimit).length;

    return (
      <div className="animate-fade-in delay-100">
        <div className="grid-2">
          <div className="glass-panel">
            <h2 className="flex-row gradient-text"><Zap size={24} /> Grid Sandbox</h2>
            <p>Simulate grid stress by manipulating extreme weather conditions.</p>

            <div style={{ marginTop: '24px' }}>
              <label>Target Date</label>
              <input type="date" className="input-field" value={simDate} onChange={(e) => setSimDate(e.target.value)} />
            </div>

            <div style={{ marginTop: '16px' }}>
              <label>Base Temperature (C): {simTemp}</label>
              <input type="range" min="-20" max="50" value={simTemp} onChange={(e) => setSimTemp(parseInt(e.target.value, 10))} style={{ width: '100%' }} />
            </div>

            <div style={{ marginTop: '16px' }}>
              <label>Base Humidity (%): {simHum}</label>
              <input type="range" min="10" max="100" value={simHum} onChange={(e) => setSimHum(parseInt(e.target.value, 10))} style={{ width: '100%' }} />
            </div>

            <button className="btn" style={{ marginTop: '24px', width: '100%' }} onClick={handleSimulate} disabled={loading}>
              {loading ? 'Simulating AI...' : 'Run Simulation'}
            </button>
          </div>

          {simResult && (
            <div className="glass-panel">
              <h2 className="flex-row">Simulation Report</h2>
              {overloads > 0 ? (
                <div className="badge danger flex-row simulator-status">
                  <AlertTriangle /> WARNING: Grid Overload ({overloads} hours over limit)
                </div>
              ) : (
                <div className="badge success flex-row simulator-status">
                  <CheckCircle /> SYSTEM STABLE: No overloads detected
                </div>
              )}

              <div className="grid-2" style={{ marginTop: '24px' }}>
                <div className="simulator-metric">
                  <label>Max Peak Load</label>
                  <h1>{Math.max(...chartData.map((d) => d.consumption)).toFixed(0)} <span>kWh</span></h1>
                </div>
                <div className="simulator-metric">
                  <label>Grid Limit</label>
                  <h1 className="danger-text">{maxLimit} <span>kWh</span></h1>
                </div>
              </div>
            </div>
          )}
        </div>

        {simResult && (
          <div className="glass-panel" style={{ marginTop: '24px' }}>
            <h2 className="flex-row"><Activity size={24} /> 24-Hour Forecast Profile</h2>
            <div style={{ height: '400px', marginTop: '24px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorConsumption" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.8} />
                      <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="hour" stroke="#94a3b8" />
                  <YAxis yAxisId="left" stroke="#94a3b8" />
                  <YAxis yAxisId="right" orientation="right" stroke="#ef4444" domain={[0, 60]} />
                  <Tooltip contentStyle={{ backgroundColor: 'rgba(15,23,42,0.9)', border: 'none', borderRadius: '8px' }} />
                  <Legend />
                  <Area yAxisId="left" type="monotone" dataKey="consumption" stroke="var(--primary)" fillOpacity={1} fill="url(#colorConsumption)" name="Load (kWh)" />
                  <Line yAxisId="right" type="monotone" dataKey="temperature" stroke="#ef4444" strokeDasharray="5 5" name="Temp (C)" dot={false} />
                  <Line yAxisId="left" type="step" dataKey={() => maxLimit} stroke="#ef4444" strokeWidth={2} name="Grid Limit" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderDashboard = () => {
    if (!dashboardData) {
      return (
        <div className="animate-fade-in delay-100">
          <h2 className="flex-row"><LayoutDashboard size={24} /> Energy Dashboard</h2>
          {renderFileBar()}
          <div className="glass-panel" style={{ marginTop: '24px' }}>
            <p>No datetime column detected. Dashboard requires a time-indexed CSV to aggregate by period.</p>
          </div>
        </div>
      );
    }

    const periodMap = {
      day: { data: dashboardData.dayData, label: 'Hourly (Today\'s Data)', xKey: 'label' },
      week: { data: dashboardData.weekData, label: 'Weekly Averages', xKey: 'label' },
      month: { data: dashboardData.monthData, label: 'Monthly Averages', xKey: 'label' },
      year: { data: dashboardData.yearData, label: 'Yearly Averages', xKey: 'label' },
    };

    const { data: chartData, label: periodLabel } = periodMap[dashboardPeriod];
    const numCols = csvAnalysis.numeric_columns;
    const primaryCol = numCols[0];

    // Summary KPIs from current period data
    const vals = chartData.map((r) => r[primaryCol]).filter(Boolean);
    const avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : '—';
    const peak = vals.length ? Math.max(...vals).toFixed(2) : '—';
    const low = vals.length ? Math.min(...vals).toFixed(2) : '—';
    const total = vals.length ? vals.reduce((a, b) => a + b, 0).toFixed(2) : '—';

    return (
      <div className="animate-fade-in delay-100">
        <h2 className="flex-row"><LayoutDashboard size={24} /> Energy Dashboard</h2>
        {renderFileBar()}

        {/* Period Selector */}
        <div className="dashboard-period-bar" style={{ marginTop: '24px' }}>
          {['day', 'week', 'month', 'year'].map((p) => (
            <button
              key={p}
              className={`dashboard-period-btn ${dashboardPeriod === p ? 'active' : ''}`}
              onClick={() => setDashboardPeriod(p)}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>

        {/* KPI Cards */}
        <div className="grid-4" style={{ marginTop: '20px' }}>
          <div className="metric-card kpi-card">
            <span className="metric-label">Avg ({primaryCol})</span>
            <span className="metric-value">{avg}</span>
          </div>
          <div className="metric-card kpi-card">
            <span className="metric-label">Peak</span>
            <span className="metric-value kpi-peak">{peak}</span>
          </div>
          <div className="metric-card kpi-card">
            <span className="metric-label">Low</span>
            <span className="metric-value kpi-low">{low}</span>
          </div>
          <div className="metric-card kpi-card">
            <span className="metric-label">Sum (period)</span>
            <span className="metric-value kpi-sum">{total}</span>
          </div>
        </div>

        {/* Main Area Chart */}
        <div className="glass-panel" style={{ marginTop: '24px' }}>
          <h3 className="flex-row"><Activity size={20} /> {periodLabel} — {primaryCol}</h3>
          <div style={{ height: '360px', marginTop: '16px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.75} />
                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="label" stroke="#94a3b8" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: 'rgba(15,23,42,0.95)', border: 'none', borderRadius: '8px' }}
                />
                <Area type="monotone" dataKey={primaryCol} stroke="var(--primary)" fill="url(#dashGrad)" strokeWidth={2} dot={false} connectNulls />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Multi-Column Bar Chart */}
        {numCols.length > 1 && (
          <div className="glass-panel" style={{ marginTop: '24px' }}>
            <h3 className="flex-row"><BarChart3 size={20} /> All Columns — {periodLabel}</h3>
            <div style={{ height: '360px', marginTop: '16px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="label" stroke="#94a3b8" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                  <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: 'rgba(15,23,42,0.95)', border: 'none', borderRadius: '8px' }} />
                  <Legend />
                  {numCols.map((col, idx) => (
                    <Bar key={col} dataKey={col} fill={CHART_COLORS[idx % CHART_COLORS.length]} radius={[4, 4, 0, 0]} fillOpacity={0.85} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Period Summary Table */}
        <div className="glass-panel" style={{ marginTop: '24px' }}>
          <h3 className="flex-row"><Table size={20} /> Period Summary Table</h3>
          <div className="csv-preview-wrapper" style={{ marginTop: '16px', maxHeight: '320px', overflowY: 'auto' }}>
            <table className="csv-preview-table">
              <thead>
                <tr>
                  <th>Period</th>
                  {numCols.map((col) => <th key={col}>{col}</th>)}
                </tr>
              </thead>
              <tbody>
                {chartData.map((row, idx) => (
                  <tr key={idx}>
                    <td style={{ color: 'var(--primary)', fontWeight: 600 }}>{row.label}</td>
                    {numCols.map((col) => <td key={col}>{row[col] ?? '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const renderActiveTab = () => {
    if (!csvAnalysis) return renderUpload();
    if (activeTab === 'overview') return renderOverview();
    if (activeTab === 'dashboard') return renderDashboard();
    if (activeTab === 'trends') return renderTrends();
    if (activeTab === 'distributions') return renderDistributions();
    if (activeTab === 'correlation') return renderCorrelation();
    if (activeTab === 'preview') return renderPreview();
    if (activeTab === 'simulator') return renderSimulator();
    return renderOverview();
  };

  return (
    <div className="app-container">
      <header style={{ marginBottom: '40px', textAlign: 'center' }}>
        <h1 className="gradient-text animate-fade-in">Energy Forecaster Pro</h1>
        <p className="animate-fade-in delay-100">Upload CSV data, analyze it, then explore energy and grid behavior.</p>
      </header>

      {error && <div className="badge danger global-error">{error}</div>}

      {csvAnalysis && (
        <div className="tabs animate-fade-in delay-200">
          <button className={`tab ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
            <Home size={18} /> Overview
          </button>
          <button className={`tab ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>
            <LayoutDashboard size={18} /> Dashboard
          </button>
          <button className={`tab ${activeTab === 'trends' ? 'active' : ''}`} onClick={() => setActiveTab('trends')}>
            <TrendingUp size={18} /> Trends
          </button>
          <button className={`tab ${activeTab === 'distributions' ? 'active' : ''}`} onClick={() => setActiveTab('distributions')}>
            <PieChart size={18} /> Distributions
          </button>
          <button className={`tab ${activeTab === 'correlation' ? 'active' : ''}`} onClick={() => setActiveTab('correlation')}>
            <Database size={18} /> Correlations
          </button>
          <button className={`tab ${activeTab === 'preview' ? 'active' : ''}`} onClick={() => setActiveTab('preview')}>
            <Table size={18} /> Preview
          </button>
          <button className={`tab ${activeTab === 'simulator' ? 'active' : ''}`} onClick={() => setActiveTab('simulator')}>
            <Zap size={18} /> Grid Simulator
          </button>
        </div>
      )}

      <main>{renderActiveTab()}</main>
    </div>
  );
}

export default App;
