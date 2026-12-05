package br.com.senai.analise.repository;
import br.com.senai.analise.entity.HistoricoAcao;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface HistoricoAcaoRepository extends JpaRepository<HistoricoAcao,Long> { List<HistoricoAcao> findByProtocoloIdOrderByRegistradaEmDesc(Long protocoloId); }
