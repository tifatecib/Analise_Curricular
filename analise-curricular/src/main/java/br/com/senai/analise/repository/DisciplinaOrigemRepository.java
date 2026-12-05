package br.com.senai.analise.repository;
import br.com.senai.analise.entity.DisciplinaOrigem;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface DisciplinaOrigemRepository extends JpaRepository<DisciplinaOrigem,Long> { List<DisciplinaOrigem> findByAlunoId(Long alunoId); void deleteByAlunoId(Long alunoId); }
