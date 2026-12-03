package application

import (
	"context"
	"fmt"
	"github.com/faceair/clash-speedtest/core/history"
	"github.com/faceair/clash-speedtest/core/monitor"
)

func (s *AppService) ReadObservationScope(ctx context.Context, q history.ObservationQuery) ([]history.ObservationRow, error) {
	if !q.Valid() {
		return nil, monitor.NewValidationError("范围摘要需要 1–64 个完整节点身份、业务及有效起止时间")
	}
	if s == nil || s.historyStore == nil {
		return nil, fmt.Errorf("history store is not initialized")
	}
	return s.historyStore.DB().ReadObservationScope(ctx, q)
}
