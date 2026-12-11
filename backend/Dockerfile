# syntax=docker/dockerfile:1
# Spring Boot 3.5 / Java 17 — build the fat jar, then run it on a JRE-only image as a non-root user.

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build

# Resolve dependencies from the POM alone so source edits do not invalidate the cache layer.
COPY pom.xml .
RUN mvn -B -ntp dependency:go-offline

COPY src ./src
RUN mvn -B -ntp -DskipTests package

FROM eclipse-temurin:17-jre AS runtime

# curl is not part of the base image; the HEALTHCHECK below needs it.
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 1001 app \
    && useradd --uid 1001 --gid app --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app
COPY --from=build --chown=app:app /build/target/medical-erp-backend.jar /app/app.jar
RUN mkdir -p /app/storage/documents && chown -R app:app /app/storage

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError" \
    SERVER_PORT=8080

EXPOSE 8080
USER app

# start-period covers Flyway + Hibernate schema validation on first boot.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=5 \
    CMD curl -fsS "http://127.0.0.1:${SERVER_PORT:-8080}/actuator/health" >/dev/null || exit 1

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
