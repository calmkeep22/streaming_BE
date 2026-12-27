#!/bin/sh
set -eu
umask 077
if [ ! -f /data/sentinel.conf ]; then
  {
    printf 'port 26379\ndir /data\n'
    printf 'sentinel monitor streaming-master 172.30.0.10 6379 2\n'
    printf 'sentinel auth-pass streaming-master %s\n' "$REDIS_PASSWORD"
    printf 'sentinel down-after-milliseconds streaming-master 3000\n'
    printf 'sentinel failover-timeout streaming-master 5000\n'
    printf 'sentinel parallel-syncs streaming-master 1\n'
    printf 'requirepass %s\n' "$REDIS_SENTINEL_PASSWORD"
  } > /data/sentinel.conf
fi
# 리더 선출이 실패하면 이 값의 2배 뒤에 재시도한다. 이미 만들어진 설정 파일에도 적용한다
sed -i 's/^\(sentinel failover-timeout streaming-master\) .*/\1 5000/' /data/sentinel.conf
exec redis-server /data/sentinel.conf --sentinel
