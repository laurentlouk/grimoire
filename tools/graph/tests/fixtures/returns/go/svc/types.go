package svc

type Repo struct{}

func (r *Repo) Find() int { return 0 }

type Other struct{}

func (o *Other) Find() int { return 1 }

type Service struct {
	repo  *Repo
	a, b  Other
}
