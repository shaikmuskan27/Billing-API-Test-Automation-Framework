FROM jenkins/jenkins:lts-jdk17

USER root

# Install Maven and Docker CLI so Jenkins can orchestrate MySQL + Billing API containers
RUN apt-get update && \
    apt-get install -y --no-install-recommends maven curl ca-certificates gnupg lsb-release && \
    mkdir -p /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/debian/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/debian $(lsb_release -cs) stable" \
    > /etc/apt/sources.list.d/docker.list && \
    apt-get update && \
    apt-get install -y --no-install-recommends docker-ce-cli docker-compose-plugin && \
    rm -rf /var/lib/apt/lists/*

# Pre-install required Jenkins plugins
RUN jenkins-plugin-cli --plugins \
    workflow-aggregator \
    git \
    testng-plugin \
    htmlpublisher \
    junit \
    timestamper

USER jenkins
