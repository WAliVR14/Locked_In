import { useState, useEffect, useCallback } from 'react';
import api from '../api/client';
import {
  Dumbbell,
  Plus,
  Flame,
  Moon,
  Scale,
  Clock,
  Heart,
  Footprints,
  Activity,
  Trash2,
  Calendar,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Bike,
  Zap,
  Timer,
} from 'lucide-react';
import {
  RetroCard,
  RetroButton,
  RetroBadge,
  OrnamentalDivider,
  RetroModal,
} from '../components/ui/RetroUI';

// Exact conversion factors (canonical DB unit = kg, stored to 4 decimals to prevent lb<->kg rounding drift)
const KG_TO_LB = 2.20462262185;
const LB_TO_KG = 0.45359237;

const EQUIPMENT_CHIPS = [
  'Mancuernas',
  'Barra Z',
  'Barra recta',
  'Máquina',
  'Polea',
  'Peso corporal',
];

const CARDIO_TYPES = [
  { id: 'running', label: 'Running', icon: Footprints },
  { id: 'cycling', label: 'Bici', icon: Bike },
  { id: 'ebike', label: 'Bici Eléctrica', icon: Zap },
];

const CARDIO_LABELS = {
  running: 'Running',
  cycling: 'Bici',
  ebike: 'Bici Eléctrica',
};

const formatWeightFromKg = (kg, unit) => {
  if (kg === null || kg === undefined || kg === '') return '0';
  const num = Number(kg);
  if (Number.isNaN(num) || num === 0) return '0';
  const converted = unit === 'lb' ? num * KG_TO_LB : num;
  const rounded = Math.round(converted * 10) / 10;
  return String(rounded);
};

const inputToCanonicalKg = (inputVal, unit) => {
  const num = Number(inputVal);
  if (Number.isNaN(num) || num <= 0) return 0;
  if (unit === 'lb') {
    return Number((num * LB_TO_KG).toFixed(4));
  }
  return Number(num.toFixed(2));
};

const convertInputBetweenUnits = (valStr, fromUnit, toUnit) => {
  if (fromUnit === toUnit) return valStr;
  if (valStr === '' || valStr === null || valStr === undefined) return '';
  const num = Number(valStr);
  if (Number.isNaN(num) || num === 0) return String(valStr);
  const kg = fromUnit === 'lb' ? num * LB_TO_KG : num;
  return formatWeightFromKg(kg, toUnit);
};

const buildDefaultBlocks = (unit) => [
  {
    name: 'Bloque 1 - Fuerza Principal',
    block_order: 1,
    exercises: [
      {
        name: 'Press de Banca',
        sets: 4,
        reps: 6,
        metric_type: 'reps',
        duration_seconds: 45,
        weight: formatWeightFromKg(80, unit),
        equipment: 'Barra recta',
        notes: 'RPE 8, buena técnica, listo para subir',
      },
      {
        name: 'Fondos en Paralelas',
        sets: 3,
        reps: 10,
        metric_type: 'reps',
        duration_seconds: 45,
        weight: '0',
        equipment: 'Peso corporal',
        notes: 'Sin dolor, rango completo',
      },
    ],
  },
  {
    name: 'Bloque 2 - Accesorios',
    block_order: 2,
    exercises: [
      {
        name: 'Press Militar Mancuernas',
        sets: 3,
        reps: 10,
        metric_type: 'reps',
        duration_seconds: 45,
        weight: formatWeightFromKg(22, unit),
        equipment: 'Mancuernas',
        notes: 'Última serie pesada, sentí tirón leve en hombro',
      },
      {
        name: 'Elevaciones Laterales',
        sets: 4,
        reps: 15,
        metric_type: 'reps',
        duration_seconds: 45,
        weight: formatWeightFromKg(12, unit),
        equipment: 'Mancuernas',
        notes: 'Control en la bajada, buen bombeo',
      },
    ],
  },
  {
    name: 'Bloque 3 - Core & Finisher',
    block_order: 3,
    exercises: [
      {
        name: 'Plancha Abdominal',
        sets: 3,
        reps: 0,
        metric_type: 'seconds',
        duration_seconds: 45,
        weight: '0',
        equipment: 'Peso corporal',
        notes: '45 segundos sostenidos',
      },
    ],
  },
];

export default function Health({ onDataChange }) {
  const [workouts, setWorkouts] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [summary, setSummary] = useState({
    weekly_minutes: 0,
    weekly_workouts_count: 0,
    weekly_calories: 0,
    avg_sleep_hours: 7.5,
    latest_weight_kg: 72.5,
  });
  const [loading, setLoading] = useState(true);

  // Weight unit preference (persisted in localStorage)
  const [weightUnit, setWeightUnit] = useState(() => {
    const saved = localStorage.getItem('locked_weight_unit');
    return saved === 'lb' ? 'lb' : 'kg';
  });

  // Calendar / Day filter
  const [selectedDate, setSelectedDate] = useState('');
  const [todayStr] = useState(() => new Date().toISOString().split('T')[0]);
  const [yesterdayStr] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split('T')[0];
  });

  // AI Feedback state per workout: { [workoutId]: feedbackObject }
  const [aiFeedback, setAiFeedback] = useState({});
  const [loadingAi, setLoadingAi] = useState({});

  // Expanded blocks per workout: { [workoutId]: boolean }
  const [expandedWorkouts, setExpandedWorkouts] = useState({});

  // Modal: New Workout (Strength / Cardio)
  const [showWorkoutModal, setShowWorkoutModal] = useState(false);
  const [sessionMode, setSessionMode] = useState('strength'); // 'strength' | 'cardio'
  const [workoutTitle, setWorkoutTitle] = useState('');
  const [workoutType, setWorkoutType] = useState('Strength');
  const [cardioType, setCardioType] = useState('running');
  const [distanceKm, setDistanceKm] = useState('');
  const [workoutDuration, setWorkoutDuration] = useState(60);
  const [workoutCalories, setWorkoutCalories] = useState('');
  const [workoutNotes, setWorkoutNotes] = useState('');
  const [workoutDate, setWorkoutDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [workoutBlocks, setWorkoutBlocks] = useState(() => buildDefaultBlocks(weightUnit));
  const [formError, setFormError] = useState('');

  // Modal: New Metric
  const [showMetricModal, setShowMetricModal] = useState(false);
  const [metricType, setMetricType] = useState('SleepHours');
  const [metricValue, setMetricValue] = useState('');

  const handleToggleWeightUnit = (nextUnit) => {
    if (nextUnit === weightUnit) return;
    setWorkoutBlocks((prev) =>
      prev.map((block) => ({
        ...block,
        exercises: block.exercises.map((ex) => ({
          ...ex,
          weight: convertInputBetweenUnits(ex.weight, weightUnit, nextUnit),
        })),
      }))
    );
    setWeightUnit(nextUnit);
    localStorage.setItem('locked_weight_unit', nextUnit);
  };

  const openWorkoutModal = (mode = 'strength') => {
    setFormError('');
    setSessionMode(mode);
    if (mode === 'cardio') {
      setWorkoutType('Cardio');
      setWorkoutDuration(35);
      setCardioType('running');
      setDistanceKm('');
      setWorkoutTitle('');
      setWorkoutNotes('');
      setWorkoutCalories('');
    } else {
      setWorkoutType('Strength');
      setWorkoutDuration(60);
      setWorkoutTitle('');
      setWorkoutNotes('');
      setWorkoutCalories('');
      setWorkoutBlocks(buildDefaultBlocks(weightUnit));
    }
    setShowWorkoutModal(true);
  };

  const fetchHealthData = useCallback(
    async (dateFilter = selectedDate) => {
      try {
        const params = dateFilter ? { target_date: dateFilter } : {};
        const [workoutsRes, metricsRes, summaryRes] = await Promise.all([
          api.get('/health-metrics/workouts', { params }),
          api.get('/health-metrics/metrics'),
          api.get('/health-metrics/summary'),
        ]);
        setWorkouts(workoutsRes.data);
        setMetrics(metricsRes.data);
        setSummary(summaryRes.data);
        if (onDataChange) onDataChange();
      } catch (err) {
        console.error('Error fetching health telemetry:', err);
      } finally {
        setLoading(false);
      }
    },
    [onDataChange, selectedDate]
  );

  useEffect(() => {
    let isMounted = true;
    api
      .get('/health-metrics/workouts', {
        params: selectedDate ? { target_date: selectedDate } : {},
      })
      .then((res) => {
        if (isMounted) setWorkouts(res.data);
      })
      .catch((err) => console.error('Error fetching filtered workouts:', err));

    return () => {
      isMounted = false;
    };
  }, [selectedDate]);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      api.get('/health-metrics/workouts'),
      api.get('/health-metrics/metrics'),
      api.get('/health-metrics/summary'),
    ])
      .then(([wRes, mRes, sRes]) => {
        if (isMounted) {
          setWorkouts(wRes.data);
          setMetrics(mRes.data);
          setSummary(sRes.data);
        }
      })
      .catch((err) => console.error('Initial health fetch error:', err))
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Block Manipulation Handlers
  const handleAddBlock = () => {
    const nextNum = workoutBlocks.length + 1;
    setWorkoutBlocks([
      ...workoutBlocks,
      {
        name: `Bloque ${nextNum} - Accesorios`,
        block_order: nextNum,
        exercises: [
          {
            name: '',
            sets: 3,
            reps: 10,
            metric_type: 'reps',
            duration_seconds: 45,
            weight: '0',
            equipment: '',
            notes: '',
          },
        ],
      },
    ]);
  };

  const handleRemoveBlock = (blockIndex) => {
    setWorkoutBlocks(workoutBlocks.filter((_, idx) => idx !== blockIndex));
  };

  const handleBlockNameChange = (blockIndex, newName) => {
    setWorkoutBlocks(
      workoutBlocks.map((b, idx) => (idx === blockIndex ? { ...b, name: newName } : b))
    );
  };

  const handleAddExercise = (blockIndex) => {
    setWorkoutBlocks(
      workoutBlocks.map((b, idx) =>
        idx === blockIndex
          ? {
              ...b,
              exercises: [
                ...b.exercises,
                {
                  name: '',
                  sets: 3,
                  reps: 10,
                  metric_type: 'reps',
                  duration_seconds: 45,
                  weight: '0',
                  equipment: '',
                  notes: '',
                },
              ],
            }
          : b
      )
    );
  };

  const handleRemoveExercise = (blockIndex, exerciseIndex) => {
    setWorkoutBlocks(
      workoutBlocks.map((b, idx) =>
        idx === blockIndex
          ? {
              ...b,
              exercises: b.exercises.filter((_, exIdx) => exIdx !== exerciseIndex),
            }
          : b
      )
    );
  };

  const handleExerciseChange = (blockIndex, exerciseIndex, field, value) => {
    setWorkoutBlocks(
      workoutBlocks.map((b, idx) =>
        idx === blockIndex
          ? {
              ...b,
              exercises: b.exercises.map((ex, exIdx) =>
                exIdx === exerciseIndex ? { ...ex, [field]: value } : ex
              ),
            }
          : b
      )
    );
  };

  const handleCreateWorkout = async (e) => {
    e.preventDefault();
    setFormError('');

    const isCardioMode = sessionMode === 'cardio';
    const defaultCardioTitle = `${CARDIO_LABELS[cardioType] || 'Cardio'}${
      distanceKm ? ` ${distanceKm} km` : ''
    }`;
    const finalTitle = workoutTitle.trim() || (isCardioMode ? defaultCardioTitle : '');
    if (!finalTitle) {
      setFormError('Ingresa un título para la sesión.');
      return;
    }

    let payload;
    if (isCardioMode) {
      payload = {
        title: finalTitle,
        type: 'Cardio',
        cardio_type: cardioType,
        distance_km: distanceKm ? Number(distanceKm) : null,
        duration_minutes: Number(workoutDuration) || 30,
        calories_burned: workoutCalories ? Number(workoutCalories) : null,
        notes: workoutNotes.trim() || null,
        date: workoutDate || null,
        blocks: null,
      };
    } else {
      const cleanBlocks = workoutBlocks
        .map((b, bIdx) => ({
          name: b.name || `Bloque ${bIdx + 1}`,
          block_order: bIdx + 1,
          exercises: b.exercises
            .filter((ex) => ex.name.trim().length > 0)
            .map((ex, exIdx) => {
              const isSeconds = ex.metric_type === 'seconds';
              return {
                name: ex.name.trim(),
                sets: Number(ex.sets) || 3,
                reps: isSeconds ? 0 : Number(ex.reps) || 10,
                metric_type: isSeconds ? 'seconds' : 'reps',
                duration_seconds: isSeconds ? Number(ex.duration_seconds) || 30 : null,
                weight: inputToCanonicalKg(ex.weight, weightUnit),
                equipment: ex.equipment || null,
                notes: ex.notes ? ex.notes.trim() : null,
                order_index: exIdx + 1,
              };
            }),
        }))
        .filter((b) => b.exercises.length > 0);

      payload = {
        title: finalTitle,
        type: workoutType,
        duration_minutes: Number(workoutDuration) || 45,
        calories_burned: workoutCalories ? Number(workoutCalories) : null,
        notes: workoutNotes.trim() || null,
        date: workoutDate || null,
        blocks: cleanBlocks.length > 0 ? cleanBlocks : null,
      };
    }

    try {
      await api.post('/health-metrics/workouts', payload);
      setWorkoutTitle('');
      setWorkoutNotes('');
      setDistanceKm('');
      setWorkoutDuration(60);
      setWorkoutCalories('');
      setWorkoutBlocks(buildDefaultBlocks(weightUnit));
      setShowWorkoutModal(false);
      await fetchHealthData();
    } catch (err) {
      setFormError(err?.response?.data?.detail || 'No se pudo guardar el entrenamiento.');
    }
  };

  const handleDeleteWorkout = async (id) => {
    if (!window.confirm('¿Deseas eliminar este registro de entrenamiento?')) return;
    try {
      await api.delete(`/health-metrics/workouts/${id}`);
      await fetchHealthData();
    } catch (err) {
      console.error('Error deleting workout:', err);
    }
  };

  const handleRequestAIFeedback = async (workoutId) => {
    setLoadingAi((prev) => ({ ...prev, [workoutId]: true }));
    try {
      const res = await api.post(
        `/health-metrics/workouts/${workoutId}/ai-coach?unit=${weightUnit}`
      );
      setAiFeedback((prev) => ({ ...prev, [workoutId]: res.data }));
    } catch (err) {
      console.error('Error requesting AI coach feedback:', err);
    } finally {
      setLoadingAi((prev) => ({ ...prev, [workoutId]: false }));
    }
  };

  const toggleWorkoutExpand = (workoutId) => {
    setExpandedWorkouts((prev) => ({
      ...prev,
      [workoutId]: !prev[workoutId],
    }));
  };

  const handleCreateMetric = async (e) => {
    e.preventDefault();
    if (!metricValue) return;

    let unit = 'hours';
    if (metricType === 'Weight') unit = 'kg';
    if (metricType === 'HeartRate') unit = 'bpm';

    try {
      await api.post('/health-metrics/metrics', {
        metric_type: metricType,
        value: Number(metricValue),
        unit,
      });
      setMetricValue('');
      setShowMetricModal(false);
      await fetchHealthData();
    } catch (err) {
      console.error('Error logging health metric:', err);
    }
  };

  const getWorkoutIcon = (workout) => {
    if (workout.cardio_type === 'cycling') {
      return <Bike className="w-5 h-5 text-cempasuchil" />;
    }
    if (workout.cardio_type === 'ebike') {
      return <Zap className="w-5 h-5 text-cempasuchil" />;
    }
    switch (workout.type) {
      case 'Cardio':
        return <Footprints className="w-5 h-5 text-cempasuchil" />;
      case 'Calisthenics':
        return <Activity className="w-5 h-5 text-nopal" />;
      case 'Flexibility':
        return <Heart className="w-5 h-5 text-oliva" />;
      case 'Strength':
      default:
        return <Dumbbell className="w-5 h-5 text-nopal" />;
    }
  };

  const getWorkoutBadge = (workout) => {
    if (workout.cardio_type) {
      return (
        <RetroBadge variant="cempasuchil">
          {CARDIO_LABELS[workout.cardio_type] || 'Cardio'}
        </RetroBadge>
      );
    }
    switch (workout.type) {
      case 'Cardio':
        return <RetroBadge variant="cempasuchil">Cardio & Trail</RetroBadge>;
      case 'Calisthenics':
        return <RetroBadge variant="maiz">Calistenia</RetroBadge>;
      case 'Flexibility':
        return <RetroBadge variant="oliva">Flexibilidad</RetroBadge>;
      case 'Strength':
      default:
        return <RetroBadge variant="nopal">Fuerza / Gym</RetroBadge>;
    }
  };

  // Live cardio pace/speed preview in modal
  const liveCardioMetric = (() => {
    const dist = Number(distanceKm);
    const mins = Number(workoutDuration);
    if (!dist || dist <= 0 || !mins || mins <= 0) return null;
    if (cardioType === 'running') {
      const pace = mins / dist;
      const wholeMin = Math.floor(pace);
      const secs = Math.round((pace - wholeMin) * 60);
      return `Ritmo est.: ${wholeMin}:${String(secs).padStart(2, '0')} min/km`;
    }
    const speed = (dist / (mins / 60)).toFixed(1);
    return `Velocidad est.: ${speed} km/h`;
  })();

  if (loading) {
    return (
      <div className="text-tinta-muted font-display py-12 text-center font-bold">
        Cargando Telemetría Biológica & Entrenamientos...
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-tinta/20 pb-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Dumbbell className="w-5 h-5 text-nopal" />
            <span className="text-xs uppercase font-extrabold tracking-widest text-nopal-dark">
              Bio & Gym · Rendimiento Físico & IA
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold font-display text-tinta">
            Health, Blocks & Gemini Coach
          </h1>
          <p className="text-tinta-muted text-sm mt-0.5">
            Fuerza por bloques, sesiones de cardio, isométricos y progresión con IA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Global KG / LB Toggle */}
          <div
            className="inline-flex items-center bg-crema-sunken border-2 border-tinta rounded-xl p-0.5 shadow-vintage-sm"
            role="group"
            aria-label="Unidad de peso"
          >
            {['kg', 'lb'].map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => handleToggleWeightUnit(u)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold uppercase tracking-wider transition ${
                  weightUnit === u
                    ? 'bg-nopal text-crema shadow-vintage-sm'
                    : 'text-tinta-muted hover:text-tinta'
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <RetroButton onClick={() => setShowMetricModal(true)} variant="secondary">
            <Scale className="w-4 h-4 text-oliva" /> + Métrica
          </RetroButton>
        </div>
      </div>

      {/* Mobile-First Quick Action Bar: Fuerza / Cardio */}
      <div className="grid grid-cols-2 gap-3">
        <RetroButton
          onClick={() => openWorkoutModal('strength')}
          variant="primary"
          className="py-3 text-sm justify-center"
        >
          <Dumbbell className="w-4 h-4" /> + Fuerza / Bloques
        </RetroButton>
        <RetroButton
          onClick={() => openWorkoutModal('cardio')}
          variant="accent"
          className="py-3 text-sm justify-center"
        >
          <Bike className="w-4 h-4" /> + Cardio (Run / Bici)
        </RetroButton>
      </div>

      {/* Top Telemetry KPI Panel */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <RetroCard variant="highlighted">
          <div className="flex items-center justify-between text-tinta-muted text-xs font-bold uppercase tracking-wider mb-1">
            <span>Volumen Semanal</span>
            <Clock className="w-4 h-4 text-cempasuchil" />
          </div>
          <p className="text-2xl font-extrabold font-display text-tinta">
            {summary.weekly_minutes}{' '}
            <span className="text-xs font-sans text-tinta-muted">min</span>
          </p>
        </RetroCard>

        <RetroCard>
          <div className="flex items-center justify-between text-tinta-muted text-xs font-bold uppercase tracking-wider mb-1">
            <span>Sesiones Semana</span>
            <Flame className="w-4 h-4 text-nopal" />
          </div>
          <p className="text-2xl font-extrabold font-display text-nopal">
            {summary.weekly_workouts_count}{' '}
            <span className="text-xs font-sans text-tinta-muted">sesiones</span>
          </p>
        </RetroCard>

        <RetroCard>
          <div className="flex items-center justify-between text-tinta-muted text-xs font-bold uppercase tracking-wider mb-1">
            <span>Promedio Sueño</span>
            <Moon className="w-4 h-4 text-oliva" />
          </div>
          <p className="text-2xl font-extrabold font-display text-oliva">
            {summary.avg_sleep_hours}{' '}
            <span className="text-xs font-sans text-tinta-muted">hrs / noche</span>
          </p>
        </RetroCard>

        <RetroCard>
          <div className="flex items-center justify-between text-tinta-muted text-xs font-bold uppercase tracking-wider mb-1">
            <span>Peso Corporal</span>
            <Scale className="w-4 h-4 text-cempasuchil" />
          </div>
          <p className="text-2xl font-extrabold font-display text-tinta">
            {summary.latest_weight_kg}{' '}
            <span className="text-xs font-sans text-tinta-muted">kg</span>
          </p>
        </RetroCard>
      </div>

      {/* Day Selector / Calendar Filter Bar */}
      <RetroCard className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-crema-paper">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-nopal" />
          <span className="text-xs font-bold uppercase tracking-wider text-tinta">
            Filtrar Rutinas por Fecha:
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate('')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition border ${
              selectedDate === ''
                ? 'bg-nopal text-crema border-tinta shadow-vintage-sm'
                : 'bg-crema text-tinta-muted border-tinta/30 hover:bg-maiz-soft'
            }`}
          >
            Todas ({workouts.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(todayStr)}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition border ${
              selectedDate === todayStr
                ? 'bg-nopal text-crema border-tinta shadow-vintage-sm'
                : 'bg-crema text-tinta-muted border-tinta/30 hover:bg-maiz-soft'
            }`}
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(yesterdayStr)}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition border ${
              selectedDate === yesterdayStr
                ? 'bg-nopal text-crema border-tinta shadow-vintage-sm'
                : 'bg-crema text-tinta-muted border-tinta/30 hover:bg-maiz-soft'
            }`}
          >
            Ayer
          </button>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="bg-crema border-2 border-tinta rounded-lg px-2.5 py-0.5 text-xs text-tinta font-semibold focus:outline-none focus:ring-1 focus:ring-nopal"
          />
        </div>
      </RetroCard>

      {/* Main Grid: Left (Workouts List), Right (Quick Info & Biometrics) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Workouts History (2 cols) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Dumbbell className="w-5 h-5 text-nopal" />
              <h2 className="text-xl font-bold font-display text-tinta">
                Bitácora de Entrenamientos
              </h2>
              <RetroBadge variant="default" className="text-xs">
                {workouts.length} {workouts.length === 1 ? 'sesión' : 'sesiones'}
              </RetroBadge>
            </div>
          </div>

          {workouts.length === 0 ? (
            <RetroCard variant="dashed" className="p-8 text-center">
              <p className="text-tinta-muted text-sm font-bold">
                No se encontraron entrenamientos para la fecha seleccionada.
              </p>
              <p className="text-xs text-tinta-muted mt-1">
                Usa los botones de arriba para registrar una sesión de Fuerza o Cardio.
              </p>
            </RetroCard>
          ) : (
            <div className="space-y-4">
              {workouts.map((workout) => {
                const isExpanded = expandedWorkouts[workout.id] ?? true;
                const feedback = aiFeedback[workout.id];
                const isAiLoading = loadingAi[workout.id];
                const hasBlocks = workout.blocks && workout.blocks.length > 0;
                const cardioSummary = (() => {
                  if (!workout.distance_km || !workout.duration_minutes) return null;
                  if ((workout.cardio_type || 'running') === 'running') {
                    const pace = workout.duration_minutes / workout.distance_km;
                    const m = Math.floor(pace);
                    const s = Math.round((pace - m) * 60);
                    return `${m}:${String(s).padStart(2, '0')} min/km`;
                  }
                  return `${(workout.distance_km / (workout.duration_minutes / 60)).toFixed(1)} km/h`;
                })();

                return (
                  <RetroCard
                    key={workout.id}
                    className="p-4 space-y-3.5 hover:bg-crema-paper transition-all"
                  >
                    {/* Header Row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-tinta/10 pb-2.5">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-crema-sunken border-2 border-tinta flex items-center justify-center shrink-0">
                          {getWorkoutIcon(workout)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold font-display text-base text-tinta">
                              {workout.title}
                            </span>
                            {getWorkoutBadge(workout)}
                          </div>
                          {workout.notes && (
                            <p className="text-xs text-tinta-muted mt-0.5">{workout.notes}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-3 text-xs text-tinta-muted font-medium mt-1">
                            {workout.distance_km && (
                              <span className="flex items-center gap-1 font-bold text-tinta">
                                📏 {workout.distance_km} km
                              </span>
                            )}
                            <span className="flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-cempasuchil" />
                              {workout.duration_minutes} min
                            </span>
                            {cardioSummary && (
                              <span className="font-mono text-[11px] bg-crema-sunken px-1.5 py-0.5 rounded border border-tinta/20 text-tinta">
                                {cardioSummary}
                              </span>
                            )}
                            {workout.calories_burned && (
                              <span className="flex items-center gap-1">
                                <Flame className="w-3.5 h-3.5 text-semantic-danger" />
                                {workout.calories_burned} kcal
                              </span>
                            )}
                            <span className="flex items-center gap-1 font-mono">
                              <Calendar className="w-3 h-3 text-nopal" />
                              {workout.date}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <RetroButton
                          onClick={() => handleRequestAIFeedback(workout.id)}
                          variant="oliva"
                          disabled={isAiLoading}
                          className="py-1.5 px-2.5 text-xs"
                          title="Obtener sugerencias de progresión del Gemini AI Coach"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${isAiLoading ? 'animate-spin' : ''}`} />
                          {isAiLoading ? 'Analizando...' : 'Feedback IA'}
                        </RetroButton>

                        {hasBlocks && (
                          <button
                            type="button"
                            onClick={() => toggleWorkoutExpand(workout.id)}
                            className="p-1.5 text-tinta-muted hover:text-tinta rounded-lg border border-tinta/20 bg-crema-sunken"
                            title={isExpanded ? 'Colapsar bloques' : 'Expandir bloques'}
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteWorkout(workout.id)}
                          className="p-1.5 text-tinta-muted hover:text-semantic-danger rounded-lg transition"
                          title="Eliminar sesión"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* AI Coach Feedback Card (if requested) */}
                    {feedback && (
                      <div className="p-3.5 rounded-xl border-2 border-nopal bg-crema-sunken/80 space-y-2 shadow-vintage-sm">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-1.5 text-nopal font-bold text-xs uppercase tracking-wider">
                            <Sparkles className="w-4 h-4" />
                            <span>Gemini AI Coach ({feedback.preferred_unit?.toUpperCase() || weightUnit.toUpperCase()})</span>
                          </div>
                          <RetroBadge variant="nopal" className="text-[10px]">
                            {feedback.coach_verdict}
                          </RetroBadge>
                        </div>
                        <p className="text-xs text-tinta font-medium leading-relaxed">
                          {feedback.overall_assessment}
                        </p>

                        {feedback.suggestions && feedback.suggestions.length > 0 && (
                          <div className="space-y-1.5 pt-1.5 border-t border-tinta/10">
                            <span className="text-[10px] font-extrabold uppercase tracking-widest text-tinta-muted block">
                              Progresiones y Ajustes Recomendados:
                            </span>
                            {feedback.suggestions.map((s, idx) => (
                              <div
                                key={idx}
                                className="p-2 rounded-lg bg-crema-paper border border-tinta/20 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                              >
                                <div className="space-y-0.5">
                                  <span className="font-bold text-tinta">{s.exercise}:</span>{' '}
                                  <span className="text-tinta-muted text-[11px]">
                                    {s.justification}
                                  </span>
                                </div>
                                <RetroBadge
                                  variant={
                                    s.action.includes('Sobrecarga') || s.action.includes('Progresión')
                                      ? 'cempasuchil'
                                      : 'oliva'
                                  }
                                  className="text-[10px] shrink-0 self-start sm:self-center"
                                >
                                  {s.action}
                                </RetroBadge>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Structured Blocks & Exercises */}
                    {isExpanded && hasBlocks && (
                      <div className="space-y-2.5 pt-1">
                        {workout.blocks.map((block, bIdx) => (
                          <div
                            key={bIdx}
                            className="p-3 rounded-xl border border-tinta/25 bg-crema-sunken/40 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-extrabold text-tinta uppercase tracking-wide">
                                {block.name}
                              </span>
                              <RetroBadge variant="default" className="text-[10px]">
                                {block.exercises.length}{' '}
                                {block.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}
                              </RetroBadge>
                            </div>

                            <div className="space-y-1.5">
                              {block.exercises.map((ex, exIdx) => {
                                const isSeconds = ex.metric_type === 'seconds';
                                const displayWeight = formatWeightFromKg(ex.weight, weightUnit);
                                return (
                                  <div
                                    key={exIdx}
                                    className="p-2 rounded-lg bg-crema-paper border border-tinta/20 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-tinta">{ex.name}</span>
                                      {ex.equipment && (
                                        <RetroBadge variant="maiz" className="text-[10px] py-0 px-1.5">
                                          {ex.equipment}
                                        </RetroBadge>
                                      )}
                                      <span className="font-mono text-tinta-muted bg-crema px-1.5 py-0.5 rounded border border-tinta/20 text-[11px]">
                                        {isSeconds
                                          ? `${ex.sets} × ${ex.duration_seconds || ex.reps}s`
                                          : `${ex.sets} × ${ex.reps}`}
                                        {Number(ex.weight) > 0
                                          ? ` @ ${displayWeight} ${weightUnit}`
                                          : ''}
                                      </span>
                                    </div>
                                    {ex.notes && (
                                      <div className="text-[11px] text-tinta-muted italic bg-crema-sunken px-2 py-0.5 rounded border border-tinta/10">
                                        📝 &ldquo;{ex.notes}&rdquo;
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </RetroCard>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Biometric Telemetry */}
        <div className="space-y-6">
          <RetroCard className="space-y-3 p-4">
            <div className="flex items-center gap-2 border-b-2 border-tinta/10 pb-2">
              <Flame className="w-5 h-5 text-cempasuchil" />
              <h3 className="font-extrabold font-display text-base text-tinta">
                Registro Rápido
              </h3>
            </div>
            <p className="text-xs text-tinta-muted leading-relaxed">
              Los pesos se guardan en <strong>kg</strong> canónicos y se muestran automáticamente en{' '}
              <strong>{weightUnit.toUpperCase()}</strong>. Selecciona el modo de tu sesión:
            </p>
            <div className="grid grid-cols-2 gap-2">
              <RetroButton
                onClick={() => openWorkoutModal('strength')}
                variant="primary"
                className="py-2 text-xs justify-center"
              >
                <Dumbbell className="w-3.5 h-3.5" /> Fuerza
              </RetroButton>
              <RetroButton
                onClick={() => openWorkoutModal('cardio')}
                variant="accent"
                className="py-2 text-xs justify-center"
              >
                <Bike className="w-3.5 h-3.5" /> Cardio
              </RetroButton>
            </div>
          </RetroCard>

          {/* Biometrics List Widget */}
          <RetroCard className="space-y-3">
            <div className="flex items-center justify-between border-b-2 border-tinta/10 pb-2">
              <div className="flex items-center gap-2">
                <Moon className="w-5 h-5 text-oliva" />
                <h3 className="font-extrabold font-display text-base text-tinta">
                  Biometría & Recuperación
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMetricModal(true)}
                className="text-xs font-bold text-nopal hover:underline"
              >
                + Registrar
              </button>
            </div>

            <div className="space-y-2">
              {metrics.slice(0, 5).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-tinta/20 bg-crema"
                >
                  <div className="flex items-center gap-2">
                    {m.metric_type === 'SleepHours' ? (
                      <Moon className="w-4 h-4 text-oliva" />
                    ) : m.metric_type === 'Weight' ? (
                      <Scale className="w-4 h-4 text-cempasuchil" />
                    ) : (
                      <Heart className="w-4 h-4 text-semantic-danger" />
                    )}
                    <span className="text-xs font-bold text-tinta">
                      {m.metric_type === 'SleepHours'
                        ? 'Sueño'
                        : m.metric_type === 'Weight'
                          ? 'Peso'
                          : 'FC Reposo'}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-xs font-extrabold font-display text-tinta">
                      {m.value} {m.unit}
                    </span>
                    <span className="text-[10px] text-tinta-muted block">{m.date}</span>
                  </div>
                </div>
              ))}
            </div>
          </RetroCard>
        </div>
      </div>

      {/* Modal: Workout Capture (Fuerza / Cardio) */}
      <RetroModal
        isOpen={showWorkoutModal}
        onClose={() => setShowWorkoutModal(false)}
        title={
          sessionMode === 'cardio'
            ? 'Registrar Sesión de Cardio'
            : 'Registrar Sesión de Fuerza por Bloques'
        }
      >
        <form onSubmit={handleCreateWorkout} className="space-y-4 max-h-[78vh] overflow-y-auto pr-1">
          {formError && (
            <div className="p-2.5 rounded-xl border-2 border-semantic-danger bg-semantic-danger/10 text-semantic-danger text-xs font-bold">
              {formError}
            </div>
          )}

          {/* Mode Selector: Fuerza / Cardio */}
          <div className="grid grid-cols-2 gap-2 bg-crema-sunken p-1.5 rounded-xl border-2 border-tinta">
            <button
              type="button"
              onClick={() => {
                setSessionMode('strength');
                setWorkoutType('Strength');
              }}
              className={`py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5 transition ${
                sessionMode === 'strength'
                  ? 'bg-nopal text-crema border border-tinta shadow-vintage-sm'
                  : 'text-tinta-muted'
              }`}
            >
              <Dumbbell className="w-4 h-4" /> Fuerza
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionMode('cardio');
                setWorkoutType('Cardio');
              }}
              className={`py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5 transition ${
                sessionMode === 'cardio'
                  ? 'bg-cempasuchil text-crema border border-tinta shadow-vintage-sm'
                  : 'text-tinta-muted'
              }`}
            >
              <Bike className="w-4 h-4" /> Cardio
            </button>
          </div>

          {sessionMode === 'cardio' ? (
            /* ── CARDIO CAPTURE FORM ── */
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1.5">
                  Modalidad de Cardio
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CARDIO_TYPES.map((ct) => {
                    const Icon = ct.icon;
                    const active = cardioType === ct.id;
                    return (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => setCardioType(ct.id)}
                        className={`py-2.5 px-2 rounded-xl border-2 text-xs font-bold flex flex-col items-center gap-1 transition ${
                          active
                            ? 'bg-cempasuchil text-crema border-tinta shadow-vintage-sm'
                            : 'bg-crema text-tinta-muted border-tinta/30 hover:bg-maiz-soft'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{ct.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Distancia (km)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.1"
                    required
                    placeholder="Ej. 5.5"
                    value={distanceKm}
                    onChange={(e) => setDistanceKm(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2.5 text-base font-extrabold text-tinta"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Duración (min)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="600"
                    required
                    value={workoutDuration}
                    onChange={(e) => setWorkoutDuration(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2.5 text-base font-extrabold text-tinta"
                  />
                </div>
              </div>

              {liveCardioMetric && (
                <div className="p-2.5 rounded-xl bg-maiz-soft border border-tinta/30 text-xs font-bold text-tinta flex items-center justify-between">
                  <span>Telemetría en vivo</span>
                  <span className="font-mono text-nopal">{liveCardioMetric}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Título (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder={`Ej. ${CARDIO_LABELS[cardioType]} matutino`}
                    value={workoutTitle}
                    onChange={(e) => setWorkoutTitle(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-xs font-semibold text-tinta"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={workoutDate}
                    onChange={(e) => setWorkoutDate(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-xs font-semibold text-tinta"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                  Notas / Sensaciones (para AI Coach)
                </label>
                <textarea
                  rows={2}
                  placeholder="Ej. Ritmo fluido en parque, asistencia eco en subidas, leve fatiga en gemelos..."
                  value={workoutNotes}
                  onChange={(e) => setWorkoutNotes(e.target.value)}
                  className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-xs text-tinta"
                />
              </div>

              <RetroButton type="submit" variant="accent" className="w-full py-3">
                Guardar Sesión de Cardio
              </RetroButton>
            </div>
          ) : (
            /* ── STRENGTH / BLOCKS CAPTURE FORM ── */
            <div className="space-y-4">
              {/* General Workout Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Título del Entrenamiento
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Ej. Push-Pull-Legs (Fuerza)"
                    value={workoutTitle}
                    onChange={(e) => setWorkoutTitle(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-sm text-tinta font-semibold focus:outline-none focus:ring-2 focus:ring-nopal"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={workoutDate}
                    onChange={(e) => setWorkoutDate(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-sm font-semibold text-tinta"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Disciplina
                  </label>
                  <select
                    value={workoutType}
                    onChange={(e) => setWorkoutType(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-2 py-2 text-xs font-semibold text-tinta"
                  >
                    <option value="Strength">Fuerza</option>
                    <option value="Calisthenics">Calistenia</option>
                    <option value="Flexibility">Movilidad</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Minutos
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="5"
                    max="300"
                    required
                    value={workoutDuration}
                    onChange={(e) => setWorkoutDuration(e.target.value)}
                    className="w-full bg-crema border-2 border-tinta rounded-xl px-2.5 py-2 text-xs font-semibold text-tinta"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                    Unidad Peso
                  </label>
                  <div className="grid grid-cols-2 bg-crema-sunken border-2 border-tinta rounded-xl p-0.5">
                    {['kg', 'lb'].map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => handleToggleWeightUnit(u)}
                        className={`py-1.5 rounded-lg text-[11px] font-extrabold uppercase transition ${
                          weightUnit === u ? 'bg-nopal text-crema' : 'text-tinta-muted'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
                  Notas Generales
                </label>
                <input
                  type="text"
                  placeholder="Ej. Gimnasio FORVIA HELLA, descanso 90s..."
                  value={workoutNotes}
                  onChange={(e) => setWorkoutNotes(e.target.value)}
                  className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-xs text-tinta"
                />
              </div>

              <OrnamentalDivider label={`Bloques & Ejercicios (${weightUnit.toUpperCase()})`} />

              {/* Dynamic Blocks Section */}
              <div className="space-y-4">
                {workoutBlocks.map((block, bIdx) => (
                  <div
                    key={bIdx}
                    className="p-3 rounded-xl border-2 border-tinta bg-crema-sunken/60 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={block.name}
                        onChange={(e) => handleBlockNameChange(bIdx, e.target.value)}
                        className="font-bold text-xs uppercase tracking-wider text-tinta bg-crema border border-tinta/30 rounded-lg px-2.5 py-1 flex-1 focus:ring-1 focus:ring-nopal"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAddExercise(bIdx)}
                          className="px-2 py-1 text-[11px] font-bold bg-nopal text-crema rounded-lg shadow-vintage-sm hover:bg-nopal-light"
                        >
                          + Ejercicio
                        </button>
                        {workoutBlocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveBlock(bIdx)}
                            className="p-1 text-semantic-danger hover:bg-semantic-danger/10 rounded"
                            title="Eliminar bloque"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Exercises in this block */}
                    <div className="space-y-2.5">
                      {block.exercises.map((ex, exIdx) => {
                        const isSeconds = ex.metric_type === 'seconds';
                        return (
                          <div
                            key={exIdx}
                            className="p-2.5 rounded-lg border border-tinta/25 bg-crema space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                required
                                placeholder="Nombre del Ejercicio (ej. Press de Banca, Plancha)"
                                value={ex.name}
                                onChange={(e) =>
                                  handleExerciseChange(bIdx, exIdx, 'name', e.target.value)
                                }
                                className="flex-1 bg-crema-paper border border-tinta/40 rounded px-2 py-1.5 text-xs font-bold text-tinta"
                              />
                              {block.exercises.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveExercise(bIdx, exIdx)}
                                  className="p-1 text-tinta-muted hover:text-semantic-danger"
                                  title="Quitar ejercicio"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Equipment Quick Chips (optional, mobile-friendly) */}
                            <div className="flex flex-wrap gap-1">
                              {EQUIPMENT_CHIPS.map((eq) => {
                                const selected = ex.equipment === eq;
                                return (
                                  <button
                                    key={eq}
                                    type="button"
                                    onClick={() =>
                                      handleExerciseChange(
                                        bIdx,
                                        exIdx,
                                        'equipment',
                                        selected ? '' : eq
                                      )
                                    }
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                      selected
                                        ? 'bg-nopal text-crema border-tinta'
                                        : 'bg-crema-paper text-tinta-muted border-tinta/25 hover:bg-maiz-soft'
                                    }`}
                                  >
                                    {eq}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Sets, Reps/Seconds toggle, and Weight */}
                            <div className="grid grid-cols-3 gap-2 items-end">
                              <div>
                                <label className="text-[10px] font-bold uppercase text-tinta-muted block mb-0.5">
                                  Series
                                </label>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min="1"
                                  value={ex.sets}
                                  onChange={(e) =>
                                    handleExerciseChange(bIdx, exIdx, 'sets', e.target.value)
                                  }
                                  className="w-full bg-crema-paper border border-tinta/40 rounded px-2 py-1 text-xs font-semibold text-tinta"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-0.5">
                                  <label className="text-[10px] font-bold uppercase text-tinta-muted flex items-center gap-0.5">
                                    {isSeconds ? (
                                      <>
                                        <Timer className="w-2.5 h-2.5 text-cempasuchil" /> Seg
                                      </>
                                    ) : (
                                      'Reps'
                                    )}
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleExerciseChange(
                                        bIdx,
                                        exIdx,
                                        'metric_type',
                                        isSeconds ? 'reps' : 'seconds'
                                      )
                                    }
                                    className="text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded bg-crema-sunken border border-tinta/30 text-nopal hover:bg-maiz-soft"
                                  >
                                    {isSeconds ? '→ Reps' : '→ Seg'}
                                  </button>
                                </div>
                                {isSeconds ? (
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    placeholder="45"
                                    value={ex.duration_seconds}
                                    onChange={(e) =>
                                      handleExerciseChange(
                                        bIdx,
                                        exIdx,
                                        'duration_seconds',
                                        e.target.value
                                      )
                                    }
                                    className="w-full bg-crema-paper border border-tinta/40 rounded px-2 py-1 text-xs font-semibold text-tinta"
                                  />
                                ) : (
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    value={ex.reps}
                                    onChange={(e) =>
                                      handleExerciseChange(bIdx, exIdx, 'reps', e.target.value)
                                    }
                                    className="w-full bg-crema-paper border border-tinta/40 rounded px-2 py-1 text-xs font-semibold text-tinta"
                                  />
                                )}
                              </div>

                              <div>
                                <label className="text-[10px] font-bold uppercase text-tinta-muted block mb-0.5">
                                  Peso ({weightUnit})
                                </label>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="0.5"
                                  min="0"
                                  value={ex.weight}
                                  onChange={(e) =>
                                    handleExerciseChange(bIdx, exIdx, 'weight', e.target.value)
                                  }
                                  className="w-full bg-crema-paper border border-tinta/40 rounded px-2 py-1 text-xs font-semibold text-tinta"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="text-[10px] font-bold uppercase text-tinta-muted block mb-0.5">
                                Contexto Físico / RPE / Fatiga (Clave para IA)
                              </label>
                              <input
                                type="text"
                                placeholder="Ej. 'Me costó subir', 'sentí tirón', 'muy fluido, subir peso'..."
                                value={ex.notes}
                                onChange={(e) =>
                                  handleExerciseChange(bIdx, exIdx, 'notes', e.target.value)
                                }
                                className="w-full bg-crema-paper border border-tinta/40 rounded px-2 py-1 text-xs text-tinta placeholder:text-tinta-muted/70"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddBlock}
                  className="w-full py-2 border-2 border-dashed border-tinta/40 rounded-xl text-xs font-bold text-nopal hover:bg-maiz-soft/50 transition flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Añadir Nuevo Bloque de Ejercicios
                </button>
              </div>

              <OrnamentalDivider label="Guardar" />

              <RetroButton type="submit" variant="primary" className="w-full py-2.5">
                Guardar Entrenamiento Completo
              </RetroButton>
            </div>
          )}
        </form>
      </RetroModal>

      {/* Modal: New Metric */}
      <RetroModal
        isOpen={showMetricModal}
        onClose={() => setShowMetricModal(false)}
        title="Registrar Métrica Biológica"
      >
        <form onSubmit={handleCreateMetric} className="space-y-4">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
              Tipo de Métrica
            </label>
            <select
              value={metricType}
              onChange={(e) => setMetricType(e.target.value)}
              className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-sm font-semibold text-tinta"
            >
              <option value="SleepHours">Horas de Sueño (horas)</option>
              <option value="Weight">Peso Corporal (kg)</option>
              <option value="HeartRate">Frecuencia Cardíaca Reposo (bpm)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-tinta-muted block mb-1">
              Valor
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              required
              autoFocus
              placeholder="Ej. 7.5 (sueño) o 72.5 (peso)"
              value={metricValue}
              onChange={(e) => setMetricValue(e.target.value)}
              className="w-full bg-crema border-2 border-tinta rounded-xl px-3 py-2 text-sm text-tinta font-semibold"
            />
          </div>

          <RetroButton type="submit" variant="accent" className="w-full py-2.5">
            Guardar Métrica
          </RetroButton>
        </form>
      </RetroModal>
    </div>
  );
}
