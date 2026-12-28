# Hugging Face Spaces (Docker SDK). Also runs anywhere: docker build -t storefront . && docker run -p 7860:7860 storefront
FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN useradd -m -u 1000 user
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY --chown=user . .
# Rebuild the database from the seeded generator if it isn't committed
RUN [ -f ecommerce.db ] || python generate_data.py
USER user
EXPOSE 7860
CMD ["uvicorn", "server.main:app", "--host", "0.0.0.0", "--port", "7860"]
