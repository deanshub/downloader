FROM oven/bun:1

# Install mnamer in its own venv so pip doesn't fight Debian-managed Python packages
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && python3 -m venv /opt/mnamer \
    && /opt/mnamer/bin/pip install --no-cache-dir mnamer \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/mnamer/bin:$PATH"

WORKDIR /app

# Copy only package.json and bun.lockb first to leverage Docker cache
COPY package.json bun.lock ./

# Install dependencies
RUN bun install --frozen-lockfile
RUN bun pm trust --all

# Copy the rest of the application code
COPY . .

# Build the application
# RUN bun run build

# Set the default command
CMD ["bun", "run", "start"]
