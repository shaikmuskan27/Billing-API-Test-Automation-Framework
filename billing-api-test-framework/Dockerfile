FROM maven:3.9.9-eclipse-temurin-17-alpine

WORKDIR /workspace

# Pre-fetch Maven dependencies for faster CI test execution
COPY pom.xml .
RUN mvn dependency:go-offline -B

COPY testng.xml .
COPY src ./src

ENTRYPOINT ["mvn", "clean", "test", "-B"]
