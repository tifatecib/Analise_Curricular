package br.com.senai.analise.repository;
import br.com.senai.analise.entity.Aluno;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
public interface AlunoRepository extends JpaRepository<Aluno,Long> { Optional<Aluno> findByProtocoloId(Long protocoloId); }
