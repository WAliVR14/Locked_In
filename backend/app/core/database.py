# backend/app/core/database.py
import os
from sqlalchemy import event, text
from sqlmodel import SQLModel, create_engine, Session
from app.core.config import settings

db_url = settings.db_url
is_sqlite = db_url.startswith("sqlite")

# Ensure directory exists for persistent SQLite files (e.g. Render /var/data/locked_in.db)
if is_sqlite and ":///" in db_url:
    path_part = db_url.split(":///", 1)[1]
    dir_name = os.path.dirname(path_part)
    if dir_name:
        os.makedirs(dir_name, exist_ok=True)

connect_args = {"check_same_thread": False} if is_sqlite else {}

engine = create_engine(db_url, connect_args=connect_args)

# If we use local SQLite, we enable WAL mode (concurrency) and strict foreign keys.
if is_sqlite:
    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()


def init_db():
    SQLModel.metadata.create_all(engine)
    if is_sqlite:
        # Safe schema synchronization for SQLite (dev/test)
        with engine.begin() as conn:
            # Check goals table columns
            goal_cols = [
                row[1] for row in conn.execute(text("PRAGMA table_info(goals);")).fetchall()
            ]
            if "category" not in goal_cols and len(goal_cols) > 0:
                conn.execute(text("ALTER TABLE goals ADD COLUMN category VARCHAR DEFAULT 'Career';"))
            if "target_date" not in goal_cols and len(goal_cols) > 0:
                conn.execute(text("ALTER TABLE goals ADD COLUMN target_date DATE;"))

            # Check workout_logs table columns (Sprint 6: cardio_type, distance_km)
            workout_cols = [
                row[1] for row in conn.execute(text("PRAGMA table_info(workout_logs);")).fetchall()
            ]
            if len(workout_cols) > 0:
                if "cardio_type" not in workout_cols:
                    conn.execute(text("ALTER TABLE workout_logs ADD COLUMN cardio_type VARCHAR;"))
                if "distance_km" not in workout_cols:
                    conn.execute(text("ALTER TABLE workout_logs ADD COLUMN distance_km REAL;"))

            # Check exercises table columns
            exercise_cols = [
                row[1] for row in conn.execute(text("PRAGMA table_info(exercises);")).fetchall()
            ]
            if len(exercise_cols) > 0:
                if "workout_id" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN workout_id INTEGER;"))
                if "block_id" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN block_id INTEGER;"))
                if "sets" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN sets INTEGER DEFAULT 3;"))
                if "reps" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN reps INTEGER DEFAULT 10;"))
                if "metric_type" not in exercise_cols:
                    conn.execute(
                        text("ALTER TABLE exercises ADD COLUMN metric_type VARCHAR DEFAULT 'reps';")
                    )
                if "duration_seconds" not in exercise_cols:
                    conn.execute(
                        text("ALTER TABLE exercises ADD COLUMN duration_seconds INTEGER;")
                    )
                if "weight" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN weight REAL DEFAULT 0.0;"))
                if "notes" not in exercise_cols:
                    conn.execute(text("ALTER TABLE exercises ADD COLUMN notes TEXT;"))
                if "order_index" not in exercise_cols:
                    conn.execute(
                        text("ALTER TABLE exercises ADD COLUMN order_index INTEGER DEFAULT 1;")
                    )
    else:
        # Safe idempotent schema synchronization for PostgreSQL (Supabase / Render)
        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE workout_logs ADD COLUMN IF NOT EXISTS cardio_type VARCHAR;")
            )
            conn.execute(
                text(
                    "ALTER TABLE workout_logs ADD COLUMN IF NOT EXISTS distance_km DOUBLE PRECISION;"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE exercises ADD COLUMN IF NOT EXISTS metric_type VARCHAR DEFAULT 'reps';"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE exercises ADD COLUMN IF NOT EXISTS duration_seconds INTEGER;"
                )
            )
            conn.execute(
                text("ALTER TABLE exercises ALTER COLUMN equipment DROP NOT NULL;")
            )


def get_session():
    with Session(engine) as session:
        yield session
