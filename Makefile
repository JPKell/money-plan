.PHONY: dev migrate schema-sync frontend-typecheck frontend-build prod-build

dev:
	docker compose -f docker-compose.dev.yml up --build

migrate:
	/opt/app-venv/bin/alembic upgrade head

schema-sync:
	/opt/app-venv/bin/python -m app.utils.export_openapi frontend/src/types/openapi.json

frontend-typecheck:
	npm --prefix frontend run typecheck

frontend-build:
	npm --prefix frontend run build

prod-build:
	docker build -t money-plan:prod .
