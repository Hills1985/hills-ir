# HILLS v9.0 Reproducible Research Container (Ubuntu 24.04)
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git ca-certificates build-essential \
    gcc clang binutils python3 python3-pip nodejs npm \
    gcc-arm-none-eabi binutils-arm-none-eabi \
    gcc-arm-linux-gnueabihf libc6-dev-armhf-cross qemu-user \
    verilator yosys iverilog rustc \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --break-system-packages z3-solver cvc5

RUN curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh -s -- -y --default-toolchain leanprover/lean4:v4.37.1
ENV PATH="/root/.elan/bin:${PATH}"

WORKDIR /workspace/hills-ir
COPY . /workspace/hills-ir

CMD ["bash", "run_all.sh"]
