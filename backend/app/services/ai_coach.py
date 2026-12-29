# backend/app/services/ai_coach.py
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from fastapi import HTTPException
from sqlmodel import Session, select

from app.models.entities import WorkoutLog, WorkoutBlock, Exercise

KG_TO_LB = 2.20462262


def _format_weight(kg: float, unit: str = "kg") -> str:
    """Format canonical kg weight into user's preferred display unit without noisy trailing decimals."""
    if unit == "lb":
        val = round(kg * KG_TO_LB, 1)
        return f"{val:g} lb"
    val = round(kg, 1)
    return f"{val:g} kg"


def _suggest_increment_kg(exercise_name: str, equipment: Optional[str]) -> float:
    """Select an appropriate progressive overload increment in canonical kg based on equipment and lift."""
    name_l = exercise_name.lower()
    if equipment == "Peso corporal":
        return 0.0
    if equipment == "Mancuernas":
        return 2.0
    if equipment in ("Máquina", "Polea"):
        return 2.5
    if "press" in name_l or "militar" in name_l or "curl" in name_l or "elevaci" in name_l:
        return 2.5
    return 5.0


def generate_workout_feedback(
    workout_id: int,
    session: Session,
    user_id: int,
    unit: str = "kg",
) -> Dict[str, Any]:
    """
    Simulated Gemini AI Coach engine analyzing structured workout telemetry.
    Supports:
    - Cardio sessions (running, cycling, ebike) with distance, pace, and speed analysis.
    - Strength / Calisthenics blocks with reps or isometric seconds, equipment context, and RPE notes.
    - Canonical kg storage formatted in user's preferred unit (kg or lb).
    """
    preferred_unit = unit if unit in ("kg", "lb") else "kg"

    workout = session.exec(
        select(WorkoutLog).where(
            WorkoutLog.id == workout_id,
            WorkoutLog.user_id == user_id,
        )
    ).first()

    if not workout:
        raise HTTPException(status_code=404, detail="Workout not found")

    blocks = session.exec(
        select(WorkoutBlock)
        .where(WorkoutBlock.workout_id == workout.id, WorkoutBlock.user_id == user_id)
        .order_by(WorkoutBlock.block_order.asc())
    ).all()

    exercises = session.exec(
        select(Exercise)
        .where(Exercise.workout_id == workout.id, Exercise.user_id == user_id)
        .order_by(Exercise.order_index.asc())
    ).all()

    fatigue_keywords = [
        "tirón",
        "tiron",
        "dolor",
        "molestia",
        "pesado",
        "fallo",
        "calambre",
        "límite",
        "limite",
        "costó",
        "costo",
        "apenas",
        "cansado",
    ]
    overload_keywords = [
        "fácil",
        "facil",
        "sobrado",
        "subir",
        "liviano",
        "rpe 7",
        "rpe 6",
        "fluido",
        "cómodo",
        "comodo",
        "rápido",
        "rapido",
        "ligero",
    ]

    suggestions: List[Dict[str, str]] = []
    overload_count = 0
    fatigue_count = 0

    # --- Cardio metrics & coaching ---
    is_cardio = workout.type == "Cardio" or workout.cardio_type is not None
    cardio_metrics: Optional[Dict[str, Any]] = None

    if is_cardio:
        pace_min_per_km = None
        avg_speed_kmh = None
        if workout.distance_km and workout.distance_km > 0 and workout.duration_minutes > 0:
            pace_min_per_km = round(workout.duration_minutes / workout.distance_km, 2)
            avg_speed_kmh = round(workout.distance_km / (workout.duration_minutes / 60.0), 1)

        cardio_metrics = {
            "cardio_type": workout.cardio_type or "running",
            "distance_km": workout.distance_km,
            "duration_minutes": workout.duration_minutes,
            "pace_min_per_km": pace_min_per_km,
            "avg_speed_kmh": avg_speed_kmh,
        }

        w_note = (workout.notes or "").lower()
        cardio_fatigue = any(kw in w_note for kw in fatigue_keywords)
        cardio_overload = any(kw in w_note for kw in overload_keywords)
        c_label = {
            "running": "Running",
            "cycling": "Ciclismo",
            "ebike": "Bici Eléctrica (eBike)",
        }.get(workout.cardio_type or "running", "Cardio")

        if cardio_fatigue:
            fatigue_count += 1
            suggestions.append(
                {
                    "exercise": c_label,
                    "action": "Sesión regenerativa Zona 2 (-15% volumen)",
                    "notes_context": workout.notes or "Fatiga reportada en cardio",
                    "justification": (
                        f"Se detectó fatiga en tu salida de {c_label} ('{workout.notes}'). "
                        "Prioriza rodaje suave y recuperación antes de aumentar distancia."
                    ),
                }
            )
        elif workout.cardio_type == "ebike":
            next_dist = round((workout.distance_km or 10.0) * 1.15, 1)
            suggestions.append(
                {
                    "exercise": c_label,
                    "action": f"Reducir nivel de asistencia o extender a {next_dist} km",
                    "notes_context": workout.notes or "Salida en eBike",
                    "justification": (
                        f"Completaste {workout.distance_km or 0} km en {workout.duration_minutes} min "
                        f"({avg_speed_kmh or 0} km/h). Baja un nivel de asistencia en subidas para mayor estímulo aeróbico."
                    ),
                }
            )
        elif cardio_overload or (workout.distance_km and workout.distance_km > 0):
            if cardio_overload:
                overload_count += 1
            next_dist = round((workout.distance_km or 5.0) * 1.1, 1)
            metric_str = (
                f"ritmo {pace_min_per_km} min/km"
                if (workout.cardio_type or "running") == "running" and pace_min_per_km
                else f"velocidad media {avg_speed_kmh} km/h"
                if avg_speed_kmh
                else f"{workout.duration_minutes} min"
            )
            suggestions.append(
                {
                    "exercise": c_label,
                    "action": f"Progresión Aeróbica (+10% -> {next_dist} km)",
                    "notes_context": workout.notes or metric_str,
                    "justification": (
                        f"Buen bloque de {c_label} ({metric_str}). "
                        "Puedes incrementar el volumen semanal de forma segura hasta un 10%."
                    ),
                }
            )

    # --- Strength / Block exercises coaching ---
    structured_exercises: List[Dict[str, Any]] = []
    for ex in exercises:
        eq_label = f" [{ex.equipment}]" if ex.equipment else ""
        ex_metric = ex.metric_type or "reps"
        dur_sec = ex.duration_seconds if ex_metric == "seconds" else None

        structured_exercises.append(
            {
                "name": ex.name,
                "equipment": ex.equipment,
                "metric_type": ex_metric,
                "sets": ex.sets,
                "reps": ex.reps if ex_metric == "reps" else None,
                "duration_seconds": dur_sec,
                "weight_kg": ex.weight,
                "notes": ex.notes,
            }
        )

        note = (ex.notes or "").lower()
        has_fatigue = any(kw in note for kw in fatigue_keywords)
        has_overload = any(kw in note for kw in overload_keywords)

        if ex_metric == "seconds":
            sec = dur_sec or ex.reps or 30
            if has_fatigue:
                fatigue_count += 1
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": f"Mantener o reducir tiempo ({max(15, sec - 10)}s)",
                        "notes_context": ex.notes or "Fatiga isométrica detectada",
                        "justification": (
                            f"Reportaste '{ex.notes}' en isométrico. "
                            "Mantén la postura neutra y evita compensación lumbar antes de sumar segundos."
                        ),
                    }
                )
            elif has_overload:
                overload_count += 1
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": f"Progresión Isométrica (+10s -> {ex.sets}x{sec + 10}s)",
                        "notes_context": ex.notes or "Control sólido",
                        "justification": (
                            f"Excelente estabilidad ('{ex.notes}'). "
                            "Sube 10 segundos por serie en la siguiente sesión."
                        ),
                    }
                )
            else:
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": f"Consolidar {ex.sets}x{sec}s",
                        "notes_context": ex.notes or "Isométrico registrado",
                        "justification": (
                            "Mantén respiración controlada y registra tu RPE para decidir si subir +10s."
                        ),
                    }
                )
            continue

        # Standard rep-based exercise
        if has_fatigue:
            fatigue_count += 1
            suggestions.append(
                {
                    "exercise": f"{ex.name}{eq_label}",
                    "action": "Mantener peso o Descarga (-10%)",
                    "notes_context": ex.notes or "Fatiga detectada",
                    "justification": (
                        f"Reportaste '{ex.notes}'. Prioriza control excéntrico y descanso articular antes de incrementar carga."
                    ),
                }
            )
        elif has_overload:
            overload_count += 1
            inc_kg = _suggest_increment_kg(ex.name, ex.equipment)
            if inc_kg == 0.0 and ex.weight == 0:
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": f"Progresión (+2 reps -> {ex.sets}x{ex.reps + 2} o añadir lastre)",
                        "notes_context": ex.notes or "Sensación fluida",
                        "justification": (
                            f"Sensación favorable ('{ex.notes}') con peso corporal. "
                            "Añade repeticiones controladas o incorpora lastre ligero."
                        ),
                    }
                )
            else:
                eff_inc = inc_kg if inc_kg > 0 else 2.5
                new_target_kg = ex.weight + eff_inc
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": (
                            f"Sobrecarga Progresiva (+{_format_weight(eff_inc, preferred_unit)} -> "
                            f"{_format_weight(new_target_kg, preferred_unit)})"
                        ),
                        "notes_context": ex.notes or "Sensación fluida",
                        "justification": (
                            f"Sensación reportada como favorable ('{ex.notes}'). "
                            "Tu sistema neuromuscular está adaptado para subir peso."
                        ),
                    }
                )
        else:
            if ex.weight > 0:
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": (
                            f"Consolidar {ex.sets}x{ex.reps} @ "
                            f"{_format_weight(ex.weight, preferred_unit)}"
                        ),
                        "notes_context": ex.notes or "Sin observaciones",
                        "justification": (
                            "Registra notas de RPE en tu próxima sesión para afinar la recomendación de incremento."
                        ),
                    }
                )
            elif ex.equipment == "Peso corporal":
                suggestions.append(
                    {
                        "exercise": f"{ex.name}{eq_label}",
                        "action": f"Consolidar {ex.sets}x{ex.reps} (Peso corporal)",
                        "notes_context": ex.notes or "Sin observaciones",
                        "justification": (
                            "Registra tu sensación de esfuerzo (RPE) para decidir cuándo progresar en reps o lastre."
                        ),
                    }
                )

    # Global Coach Verdict
    if fatigue_count > 0:
        overall_assessment = (
            f"Sesión completada con signos de estrés mecánico o fatiga en {fatigue_count} elemento(s). "
            "Recomendado protocolo de movilidad y sueño reparador de 8h."
        )
        coach_verdict = "Cuidado con la Fatiga Acumulada: Modera el volumen en la próxima sesión."
    elif overload_count > 0:
        overall_assessment = (
            f"Excelente capacidad de esfuerzo. Detectada ventana de progresión en {overload_count} elemento(s). "
            "Estás en condiciones óptimas para subir el estímulo en la próxima semana."
        )
        coach_verdict = "Luz Verde para Progresión: ¡Aumenta la carga o volumen planificado!"
    elif is_cardio:
        dist_str = f" de {workout.distance_km} km" if workout.distance_km else ""
        overall_assessment = (
            f"Sesión de cardio ({workout.cardio_type or 'running'}){dist_str} completada en "
            f"{workout.duration_minutes} minutos."
        )
        coach_verdict = "Base Aeróbica Sólida y Constante."
    else:
        overall_assessment = (
            f"Entrenamiento {workout.type} sólido de {workout.duration_minutes} minutos. "
            f"Registraste {len(exercises)} ejercicios en {len(blocks) or 1} bloque(s)."
        )
        coach_verdict = "Consistencia y Rango de Movimiento Óptimos."

    return {
        "workout_id": workout.id,
        "title": workout.title,
        "type": workout.type,
        "cardio_type": workout.cardio_type,
        "distance_km": workout.distance_km,
        "duration_minutes": workout.duration_minutes,
        "preferred_unit": preferred_unit,
        "blocks_count": len(blocks),
        "exercises_count": len(exercises),
        "cardio_metrics": cardio_metrics,
        "overall_assessment": overall_assessment,
        "coach_verdict": coach_verdict,
        "suggestions": suggestions,
        "structured_context": {
            "workout_type": workout.type,
            "cardio_metrics": cardio_metrics,
            "exercises": structured_exercises,
            "session_notes": workout.notes,
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
