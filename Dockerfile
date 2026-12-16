FROM python:3.15-slim

WORKDIR /app
COPY . .

ENV PYTHONUNBUFFERED=1
ENV SHINE_MORE_DATA_DIR=/var/data/.shine-more

EXPOSE 4173
CMD ["python3", "server.py"]
