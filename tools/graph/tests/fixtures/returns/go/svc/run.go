package svc

func (s *Service) Run() int {
	return s.repo.Find()
}

func (s *Service) Pair() int {
	return s.b.Find()
}
